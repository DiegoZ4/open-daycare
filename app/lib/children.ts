import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";

import {
  avatarForIndex,
  initialsFromName,
  parentsSummaryFor,
  type Child,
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

const CHILD_SELECT =
  "id, room_id, full_name, birth_date, enrolled_at, medical_notes, allergy_tags, status, rooms(name)";

// Deterministic palette index from the id, so a child keeps the same avatar
// colors regardless of list order (SPEC 10 decision).
function paletteIndexForId(id: string): number {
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

function childFromRow(row: ChildRow): Child {
  const avatar = avatarForIndex(paletteIndexForId(row.id));
  return {
    id: row.id,
    roomId: row.room_id ?? undefined,
    name: row.full_name,
    initials: initialsFromName(row.full_name),
    avatarBackgroundColor: avatar.background,
    avatarTextColor: avatar.text,
    age: computeAgeES(row.birth_date),
    sala: roomNameOf(row),
    // No parent_children table yet: real children have no linked parents.
    parentsSummary: parentsSummaryFor(0),
    parents: [],
    allergies: row.allergy_tags ?? [],
    birthDate: formatDateES(row.birth_date),
    birthDateISO: row.birth_date,
    enrollment: monthYearES(row.enrolled_at),
    medicalNotes: row.medical_notes ?? undefined,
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

  return ((data ?? []) as ChildRow[]).map(childFromRow);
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

    return data ? childFromRow(data as ChildRow) : null;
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
