"use server";

import { randomInt } from "node:crypto";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import {
  // The mock stays only for the Feed/publication flow (SPEC 10);
  // children and linkParent read/write Supabase.
  parseAllergiesText,
  relationshipToDb,
} from "@/app/data/children";
import { sendInvitationEmail } from "@/app/lib/invitation-email";
import { toISODate } from "@/app/lib/date";
import { createClient } from "@/utils/supabase/server";

// Form input the modal sends after client-side validation. The date arrives
// as ISO (parsed from the masked dd/mm/yyyy input); allergies as free text
// (stored as typed, SPEC 10 decision) and the room as its DB id.
export interface ChildFormInput {
  name: string;
  birthDateISO: string;
  roomId: string;
  allergiesText: string;
  medicalNotes?: string;
}

// Real persistence (SPEC 10): inserts/updates against Supabase. RLS scopes
// every write to the logged-in user's daycare (children_*_own_daycare
// policies); client-side validation is still the first line (SPEC 04).

/** Creates a child from the modal input and refreshes the children list. */
export async function addChild(input: ChildFormInput): Promise<string> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  // enrolled_at has no form field: it is the creation day (SPEC 10).
  // photo_consent and status take their DB defaults (true / 'active').
  const { data, error } = await supabase
    .from("children")
    .insert({
      room_id: input.roomId,
      full_name: input.name,
      birth_date: input.birthDateISO,
      enrolled_at: toISODate(),
      medical_notes: input.medicalNotes ?? null,
      allergy_tags: parseAllergiesText(input.allergiesText),
    })
    .select("id")
    .single();

  if (error || !data) {
    // Surface the real Postgres/RLS error (dev overlay + server log) instead
    // of swallowing it behind a generic message.
    console.error("[addChild] Supabase error:", error);
    throw new Error(
      `No se pudo guardar el niño.${error ? ` (${error.code}: ${error.message})` : ""}`,
    );
  }

  revalidatePath("/staff/children");
  return data.id;
}

/** Updates name/date/room/allergies/notes of a child, preserving the rest. */
export async function updateChild(id: string, input: ChildFormInput): Promise<void> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { error } = await supabase
    .from("children")
    .update({
      room_id: input.roomId,
      full_name: input.name,
      birth_date: input.birthDateISO,
      medical_notes: input.medicalNotes ?? null,
      allergy_tags: parseAllergiesText(input.allergiesText),
    })
    .eq("id", id);
  // updated_at refreshes via the set_children_updated_at trigger (SPEC 10).

  if (error) {
    throw new Error("No se pudo actualizar el niño.");
  }

  revalidatePath("/staff/children");
  revalidatePath(`/staff/children/${id}`);
}

/**
 * Logical delete (SPEC 10): status → archived so the child leaves the list.
 * RLS scopes the update to the user's daycare; the action redirects back to
 * the list when done.
 */
export async function archiveChild(id: string): Promise<void> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { error } = await supabase
    .from("children")
    .update({ status: "archived" })
    .eq("id", id);

  if (error) {
    throw new Error("No se pudo archivar el niño.");
  }

  revalidatePath("/staff/children");
  redirect("/staff/children");
}

// Input the link-parent modal sends after client-side validation.
export interface ParentFormInput {
  name: string;
  email: string;
  relationship: string; // "Mamá" | "Papá" | "Tutor/a"
}

// ok returns the generated code so the modal shows it post-send (SPEC 11:
// the comp's yellow block renders AFTER the invitation is created).
// send-failed: the email could not go out — the invitation is rolled back
// so code and email always ship together (all-or-nothing, SPEC 11).
export type LinkParentResult =
  | { ok: true; code: string }
  | { ok: false; error: "duplicate-email" | "send-failed" };

// The modal sends UI labels; the DB stores enums in English (SPEC 11).
// The mapping lives in app/data/children.ts as the single source.
const RELATIONSHIP_DB = relationshipToDb;

// Five-character invitation codes, e.g. "7K4P9" (comp + schema reference).
const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function generateInvitationCode(): string {
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

// "Vence en 7 días" — the comp's static copy is now a real TTL (SPEC 11).
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Creates an invitation to link a parent with a child (SPEC 11) and emails
 * it through Resend. The code is real and persisted in `invitations` (status
 * pending, 7-day TTL). Duplicate rules: an email already linked to the child
 * is rejected; a still-pending invitation for the same email+child is
 * replaced by a new one (one-click resend). RLS scopes every write to the
 * user's daycare via invitations_*_own_daycare policies.
 */
export async function linkParent(
  childId: string,
  input: ParentFormInput,
): Promise<LinkParentResult> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { data: auth } = await supabase.auth.getUser();
  const user = auth?.user;
  if (!user) throw new Error("Tenés que estar logueado para invitar padres.");

  const email = input.email.trim().toLowerCase();

  // Duplicate check against the DB (the mock used child.parents; emails live
  // in invitations — an accepted one means the email is already linked).
  const { data: previous, error: previousError } = await supabase
    .from("invitations")
    .select("id, status")
    .eq("child_id", childId)
    .eq("email", email);
  if (previousError) {
    console.error("[linkParent] Supabase error:", previousError);
    throw new Error("No se pudo guardar la invitación.");
  }

  // Pending rows for the same email+child are the resend case: they get
  // cancelled after the new invitation + email go out successfully.

  if ((previous ?? []).some((row) => row.status === "accepted")) {
    return { ok: false, error: "duplicate-email" };
  }

  const pendingIds = (previous ?? [])
    .filter((row) => row.status === "pending")
    .map((row) => row.id);

  const expiresAt = new Date(Date.now() + INVITATION_TTL_MS).toISOString();
  const invitation = {
    child_id: childId,
    invited_by: user.id,
    full_name: input.name.trim(),
    email,
    relationship: RELATIONSHIP_DB[input.relationship] ?? "guardian",
    expires_at: expiresAt,
  };

  // Child + room for the email copy (the invitation alone has no room).
  const { data: childRow } = await supabase
    .from("children")
    .select("full_name, rooms(name)")
    .eq("id", childId)
    .single();
  const roomsOfRow = childRow?.rooms as { name: string }[] | { name: string } | null;
  const childName = childRow?.full_name ?? "";
  const roomName = Array.isArray(roomsOfRow)
    ? (roomsOfRow[0]?.name ?? "")
    : (roomsOfRow?.name ?? "");

  // All-or-nothing (SPEC 11): the invitation is created first — the email
  // needs its stored code — and rolled back (delete + restore the old
  // pending) if Resend cannot deliver. On success the replaced pendings are
  // cancelled. The code is unique: retry on collision (23505).
  let insertedCode: string | null = null;
  let lastError: { code?: string; message: string } | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await supabase
      .from("invitations")
      .insert({ ...invitation, code: generateInvitationCode() })
      .select("code")
      .single();

    if (!error && data) {
      insertedCode = data.code;
      break;
    }

    lastError = error;
    if (error?.code !== "23505") break;
  }

  if (!insertedCode) {
    console.error("[linkParent] Supabase error:", lastError);
    throw new Error("No se pudo guardar la invitación.");
  }

  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") ?? "http";
  const activateUrl = `${proto}://${host}/activate-account`;

  const emailResult = await sendInvitationEmail({
    to: email,
    code: insertedCode,
    parentName: input.name.trim(),
    childName,
    roomName,
    activateUrl,
  });

  if (!emailResult.ok) {
    // Roll back so no invitation survives without its email.
    await supabase.from("invitations").delete().eq("code", insertedCode);
    return { ok: false, error: "send-failed" };
  }

  // Reinvite completed: cancel the replaced pendings.
  if (pendingIds.length > 0) {
    const { error } = await supabase
      .from("invitations")
      .update({ status: "cancelled" })
      .in("id", pendingIds);
    if (error) {
      // Non-fatal: the invitation and its email already went out.
      console.error("[linkParent] could not cancel replaced pendings:", error);
    }
  }

  revalidatePath("/staff/children");
  revalidatePath(`/staff/children/${childId}`);
  return { ok: true, code: insertedCode };
}
