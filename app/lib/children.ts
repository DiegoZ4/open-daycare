import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";

import {
  avatarForIndex,
  initialsFromName,
  parentAvatarForIndex,
  parentsSummaryFor,
  relationshipLabelFor,
  type Child,
  type Parent,
} from "@/app/data/children";
import { computeAgeES, formatDateES, monthYearES } from "@/app/lib/date";
import { createClient } from "@/utils/supabase/server";

// Server data layer for real children (SPEC 10): queries the children of the
// logged-in user's daycare and maps rows to the display-ready Child shape the
// UI already consumes. The feed still uses the mock (see app/data/children.ts).

// Row shape returned by Supabase (rooms joined by FK name); no generated
// Database types yet (same approach as the SPEC 09 profile).
export type ChildRow = {
  id: string;
  room_id: string | null;
  full_name: string;
  birth_date: string; // "2022-03-12" (Postgres date comes as ISO)
  enrolled_at: string;
  medical_notes: string | null;
  allergy_tags: string[];
  status: "active" | "archived";
  rooms: { name: string } | { name: string }[] | null;
};

export type Room = { id: string; name: string };

const CHILD_SELECT = "id, room_id, full_name, birth_date, enrolled_at, medical_notes, allergy_tags, status, rooms(name)";
// Exported for the feed's tagged-children query (SPEC 12 reuses this row
// shape; the module keeps the children data layer).
export { CHILD_SELECT };

// Deterministic palette index from the id, so a child keeps the same avatar
// colors regardless of list order (SPEC 10 decision). Exported for the feed's
// PARA chips (SPEC 12), so both lists render identical avatars.
export function paletteIndexForId(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 100000;
  }
  return hash;
}

function roomNameOf(row: ChildRow): string {
  return Array.isArray(row.rooms)
    ? (row.rooms[0]?.name ?? "")
    : (row.rooms?.name ?? "");
}

// Pending invitation row (status pending and not expired yet); active links
// come from parent_children (name resolved through the embedded users join).
type ParentLinkRow = {
  child_id: string;
  relationship: string;
  users: { full_name: string } | { full_name: string }[] | null;
};

type PendingInvitationRow = {
  child_id: string;
  full_name: string;
  email: string;
  relationship: string;
  expires_at: string;
};

/**
 * Parents per child (SPEC 11): active links from parent_children + pending
 * invitations. RLS scopes both to the daycare (staff) or to the parent's own
 * links. Avatars follow the mock palette cycled by position in the list.
 */
async function loadParentsByChild(
  supabase: Awaited<ReturnType<typeof getSupabase>>,
  childIds: string[],
): Promise<Map<string, Parent[]>> {
  const byChild = new Map<string, Parent[]>();
  if (childIds.length === 0) return byChild;

  const now = new Date().toISOString();
  const [linksResult, invitesResult] = await Promise.all([
    supabase
      .from("parent_children")
      .select("child_id, relationship, users(full_name)")
      .in("child_id", childIds),
    supabase
      .from("invitations")
      .select("child_id, full_name, email, relationship, status, expires_at")
      .in("child_id", childIds)
      .eq("status", "pending"),
  ]);

  const links = (linksResult.data ?? []) as ParentLinkRow[];
  const invites = (invitesResult.data ?? []) as PendingInvitationRow[];

  const pushParent = (
    childId: string,
    name: string,
    email: string,
    relationship: string,
    status: Parent["status"],
    statusLabel: string,
  ) => {
    const list = byChild.get(childId) ?? [];
    const avatar = parentAvatarForIndex(list.length);
    list.push({
      name,
      email,
      initials: initialsFromName(name),
      avatarBackgroundColor: avatar.background,
      relationship,
      status,
      statusLabel,
    });
    byChild.set(childId, list);
  };

  for (const link of links) {
    const name = Array.isArray(link.users)
      ? (link.users[0]?.full_name ?? "")
      : (link.users?.full_name ?? "");
    pushParent(
      link.child_id,
      name,
      "",
      relationshipLabelFor(link.relationship),
      "active",
      "activa",
    );
  }

  for (const invite of invites) {
    // Pending but past expiry stays 'expired' in the DB; don't show it.
    if (invite.expires_at <= now) continue;
    pushParent(
      invite.child_id,
      invite.full_name,
      invite.email,
      relationshipLabelFor(invite.relationship),
      "pending",
      "invitación enviada",
    );
  }

  return byChild;
}

export function childFromRow(row: ChildRow, parents: Parent[] = []): Child {
  const avatar = avatarForIndex(paletteIndexForId(row.id));
  const activeCount = parents.filter((parent) => parent.status === "active").length;
  return {
    id: row.id,
    roomId: row.room_id ?? undefined,
    name: row.full_name,
    initials: initialsFromName(row.full_name),
    avatarBackgroundColor: avatar.background,
    avatarTextColor: avatar.text,
    age: computeAgeES(row.birth_date),
    sala: roomNameOf(row),
    // "vinculado" counts active links only; a pending invitation alone
    // still reads "sin padres vinculados" (SPEC 11).
    parentsSummary: parentsSummaryFor(activeCount),
    allergies: row.allergy_tags ?? [],
    birthDate: formatDateES(row.birth_date),
    birthDateISO: row.birth_date,
    enrollment: monthYearES(row.enrolled_at),
    medicalNotes: row.medical_notes ?? undefined,
    parents,
    // The VINCULAR chip shows only when there is nothing (no active links,
    // no pending invitations).
    ...(parents.length === 0 ? { needsParentLink: true } : {}),
  };
}

// Request-time read (uncached): the session lives in cookies and supabase-js
// reads Date.now() internally when checking token expiry — same reasons as
// auth-guard.tsx (SPEC 09 pattern) under cacheComponents.
async function getSupabase() {
  await connection();
  const cookieStore = await cookies();
  return createClient(cookieStore);
}

/** Active children of the logged-in user's daycare, oldest first. */
export async function getDaycareChildren(): Promise<Child[]> {
  const supabase = await getSupabase();
  const { data } = await supabase
    .from("children")
    .select(CHILD_SELECT)
    .eq("status", "active")
    .order("created_at", { ascending: true });

  const rows = (data ?? []) as ChildRow[];
  const parentsByChild = await loadParentsByChild(
    supabase,
    rows.map((row) => row.id),
  );
  return rows.map((row) => childFromRow(row, parentsByChild.get(row.id) ?? []));
}

// React.cache dedupes the fetch between generateMetadata and the page.
export const getChildById = cache(
  async (id: string): Promise<Child | null> => {
    // Unknown ids may be old mock slugs ("mateo-fernandez"); skip the query
    // for anything that is not a UUID and answer notFound() upstream.
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    ) {
      return null;
    }

    const supabase = await getSupabase();
    const { data } = await supabase
      .from("children")
      .select(CHILD_SELECT)
      .eq("id", id)
      .eq("status", "active") // archived children are gone for the UI
      .maybeSingle();

    if (!data) return null;
    const parentsByChild = await loadParentsByChild(supabase, [id]);
    return childFromRow(data as ChildRow, parentsByChild.get(id) ?? []);
  },
);

/** Rooms of the logged-in user's daycare (the modal's sala select). */
export async function getDaycareRooms(): Promise<Room[]> {
  const supabase = await getSupabase();
  const { data } = await supabase
    .from("rooms")
    .select("id, name")
    .order("name", { ascending: true });

  return (data ?? []) as Room[];
}
