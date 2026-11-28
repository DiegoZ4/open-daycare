"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  // Real persistence (addChild/updateChild below) no longer touches the mock;
  // `children` stays only for the in-memory linkParent flow (SPEC 05 mock).
  children,
  initialsFromName,
  parentAvatarForIndex,
  parentsSummaryFor,
  parseAllergiesText,
} from "@/app/data/children";
import type { Parent } from "@/app/data/children";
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

  revalidatePath("/children");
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

  revalidatePath("/children");
  revalidatePath(`/children/${id}`);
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

  revalidatePath("/children");
  redirect("/children");
}

// Input the link-parent modal sends after client-side validation.
export interface ParentFormInput {
  name: string;
  email: string;
  relationship: string; // "Mamá" | "Papá" | "Tutor/a"
}

export type LinkParentResult = { ok: true } | { ok: false; error: "duplicate-email" };

/**
 * Adds a pending parent to a child from the link-parent modal, preserving the
 * rest. The client blocks duplicate emails first; this rejection is the
 * safety net. Data resets when the dev server restarts (see addChild).
 */
export async function linkParent(
  childId: string,
  input: ParentFormInput,
): Promise<LinkParentResult> {
  const child = children.find((candidate) => candidate.id === childId);
  if (!child) return { ok: false, error: "duplicate-email" };

  const email = input.email.trim().toLowerCase();
  if (child.parents.some((parent) => parent.email.toLowerCase() === email)) {
    return { ok: false, error: "duplicate-email" };
  }

  const avatar = parentAvatarForIndex(child.parents.length);
  const parent: Parent = {
    name: input.name.trim(),
    email: email,
    initials: initialsFromName(input.name),
    avatarBackgroundColor: avatar.background,
    relationship: input.relationship,
    status: "pending",
    statusLabel: "invitación enviada",
  };
  child.parents.push(parent);
  child.parentsSummary = parentsSummaryFor(child.parents.length);
  // Linking a parent resolves the "VINCULAR" chip marker.
  delete child.needsParentLink;

  revalidatePath("/children");
  revalidatePath(`/children/${childId}`);
  return { ok: true };
}
