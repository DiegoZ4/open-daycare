// Server data layer for the real feed (SPEC 12): queries the posts visible
// to the logged-in user — RLS scopes the rows (staff see their whole
// daycare, parents only the posts tagged to their children, the SPEC 12
// intermediate state) — and maps them to the display-ready Post shape.
// Same runtime pattern as app/lib/children.ts: connection() + cookies()
// inside a Suspense boundary under cacheComponents.
import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";

import { avatarForIndex, type Child, initialsFromName } from "@/app/data/children";
import { CHILD_SELECT, childFromRow, paletteIndexForId, type ChildRow } from "@/app/lib/children";
import type { Post, PostAuthor, PostTargetChild, PostType } from "@/app/types/feed";
import { createClient } from "@/utils/supabase/server";

// Wide TTL so a slightly stale render never serves dead images (spec risk
// table: signed URLs + cacheComponents); every mutation revalidates "/".
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

type MeRow = {
  id: string;
  full_name: string;
  avatar_url: string | null;
  role: "admin" | "staff" | "parent";
  daycare_id: string;
  daycares: { name: string } | { name: string }[] | null;
};

type UserRef = {
  id: string;
  full_name: string;
  avatar_url: string | null;
  role: "admin" | "staff" | "parent";
};

type PostRow = {
  id: string;
  author_id: string;
  type: PostType;
  body: string;
  published_at: string;
  users: UserRef | UserRef[] | null;
};

type TagRow = { post_id: string; child_id: string };
type PhotoRow = { id: string; post_id: string; url: string; position: number };

/** PostgREST returns to-one embeds as object (arrays only when ambiguous). */
function singleRef<T>(ref: T | T[] | null): T | null {
  return Array.isArray(ref) ? (ref[0] ?? null) : ref;
}

export type FeedUser = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  role: "admin" | "staff" | "parent";
  daycareName: string;
  activeChildrenCount: number;
};

export type FeedData = { user: FeedUser; posts: Post[] };

// "familia de Mateo" / "familias de A y B" / "familias de A, B y C" —
// "toda la guardería" when everyone is tagged (or nobody: a general
// announcement without tags reads as whole-daycare too).
function audienceFor(
  firstNames: string[],
  taggedCount: number,
  activeCount: number,
): string {
  if (taggedCount === 0 || (activeCount > 0 && taggedCount >= activeCount)) {
    return "toda la guardería";
  }
  if (firstNames.length === 1) return `familia de ${firstNames[0]}`;
  if (firstNames.length === 2) {
    return `familias de ${firstNames[0]} y ${firstNames[1]}`;
  }
  return `familias de ${firstNames.slice(0, -1).join(", ")} y ${
    firstNames[firstNames.length - 1]
  }`;
}

/**
 * Everything the feed page renders: the current user's shell info (name,
 * daycare, children count) and the posts with author, tagged children,
 * photos (signed URLs) and the per-card permissions.
 */
export async function getFeedData(): Promise<FeedData | null> {
  await connection();
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  // getUser() (never getSession()) — verifies the token against the auth
  // server (SPEC 09 pattern).
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    // AuthGuard already redirects unauthenticated sessions.
    return null;
  }

  const { data: me, error: meError } = await supabase
    .from("users")
    .select("id, full_name, avatar_url, role, daycare_id, daycares(name)")
    .eq("id", user.id)
    .single();
  if (meError || !me) {
    console.error("[getFeedData] users query failed:", meError);
    return null;
  }
  const meRow = me as MeRow;

  const { count: activeChildrenCount } = await supabase
    .from("children")
    .select("id, rooms!inner(daycare_id)", { count: "exact", head: true })
    .eq("status", "active")
    .eq("rooms.daycare_id", meRow.daycare_id);

  const { data: postRows, error: postsError } = await supabase
    .from("posts")
    .select(
      "id, author_id, type, body, published_at, users!posts_author_id_fkey(id, full_name, avatar_url, role)",
    )
    .order("published_at", { ascending: false });
  if (postsError) {
    console.error("[getFeedData] posts query failed:", postsError);
  }
  const rows = (postRows ?? []) as PostRow[];

  const postIds = rows.map((row) => row.id);
  const tagsByPost = new Map<string, string[]>();
  const photosByPost = new Map<string, PhotoRow[]>();
  if (postIds.length > 0) {
    const [tagsResult, photosResult] = await Promise.all([
      supabase
        .from("post_children")
        .select("post_id, child_id")
        .in("post_id", postIds),
      supabase
        .from("post_photos")
        .select("id, post_id, url, position")
        .in("post_id", postIds)
        .order("position", { ascending: true }),
    ]);
    for (const tag of (tagsResult.data ?? []) as TagRow[]) {
      const list = tagsByPost.get(tag.post_id) ?? [];
      list.push(tag.child_id);
      tagsByPost.set(tag.post_id, list);
    }
    for (const photo of (photosResult.data ?? []) as PhotoRow[]) {
      const list = photosByPost.get(photo.post_id) ?? [];
      list.push(photo);
      photosByPost.set(photo.post_id, list);
    }
  }

  // Tagged children mapped to the display shape — the same mapper the
  // /children list uses, so avatars/ages stay consistent across screens.
  const childIds = [...new Set([...tagsByPost.values()].flat())];
  const childrenById = new Map<string, Child>();
  if (childIds.length > 0) {
    const { data: childRows, error: childError } = await supabase
      .from("children")
      .select(CHILD_SELECT)
      .in("id", childIds);
    if (childError) {
      console.error("[getFeedData] children query failed:", childError);
    }
    for (const row of (childRows ?? []) as ChildRow[]) {
      childrenById.set(row.id, childFromRow(row, []));
    }
  }

  const allPaths = [...photosByPost.values()]
    .flat()
    .map((photo) => photo.url);
  const signedByPath = new Map<string, string>();
  if (allPaths.length > 0) {
    const { data: signed, error: signError } = await supabase.storage
      .from("post-photos")
      .createSignedUrls(allPaths, SIGNED_URL_TTL_SECONDS);
    if (signError) {
      console.error("[getFeedData] signed urls failed:", signError);
    }
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) {
        signedByPath.set(item.path, item.signedUrl);
      }
    }
  }

  const posts: Post[] = rows.map((row) => {
    const authorRef = singleRef(row.users);
    const author: PostAuthor = {
      id: authorRef?.id ?? row.author_id,
      fullName: authorRef?.full_name ?? "",
      avatarUrl: authorRef?.avatar_url ?? null,
      role: authorRef?.role ?? "staff",
    };
    const taggedIds = tagsByPost.get(row.id) ?? [];
    const taggedChildren = taggedIds
      .map((childId) => childrenById.get(childId))
      .filter((child): child is Child => Boolean(child));

    return {
      id: row.id,
      author,
      type: row.type,
      body: row.body,
      publishedAt: row.published_at,
      children: taggedChildren,
      photos: (photosByPost.get(row.id) ?? []).map((photo) => ({
        id: photo.id,
        url: signedByPath.get(photo.url) ?? "",
        position: photo.position,
      })),
      isOwn: row.author_id === meRow.id,
      canDelete: row.author_id === meRow.id || meRow.role === "admin",
      audience: audienceFor(
        taggedChildren.map((child) => child.name.split(" ")[0] ?? child.name),
        taggedChildren.length,
        activeChildrenCount ?? 0,
      ),
    };
  });

  return {
    user: {
      id: meRow.id,
      fullName: meRow.full_name,
      avatarUrl: meRow.avatar_url,
      role: meRow.role,
      daycareName: singleRef(meRow.daycares)?.name ?? "",
      activeChildrenCount: activeChildrenCount ?? 0,
    },
    posts,
  };
}

type TargetChildRow = { id: string; full_name: string; photo_consent: boolean };

/**
 * Active children for the PARA chips of the publish modal. Same avatar
 * palette mapping as /children (deterministic by id). RLS scopes the rows:
 * staff get their daycare's children, a parent only their own.
 * React.cache dedupes the fetch between the shell (AuthGuard) and the feed
 * page — one query per request.
 */
export const getFeedTargetChildren = cache(
  async (): Promise<PostTargetChild[]> => {
    await connection();
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data: me } = await supabase
    .from("users")
    .select("daycare_id")
    .eq("id", user.id)
    .single();
  const daycareId = (me as { daycare_id: string } | null)?.daycare_id;
  if (!daycareId) return [];

  const { data, error } = await supabase
    .from("children")
    .select("id, full_name, photo_consent, rooms!inner(daycare_id)")
    .eq("status", "active")
    .eq("rooms.daycare_id", daycareId)
    .order("full_name");
  if (error) {
    console.error("[getFeedTargetChildren] query failed:", error);
    return [];
  }

  return ((data ?? []) as TargetChildRow[]).map((row) => {
    const avatar = avatarForIndex(paletteIndexForId(row.id));
    return {
      id: row.id,
      name: row.full_name,
      initials: initialsFromName(row.full_name),
      avatarBackgroundColor: avatar.background,
      avatarTextColor: avatar.text,
      photoConsent: row.photo_consent,
    };
  });
  },
);
