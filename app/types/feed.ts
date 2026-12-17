// SPEC 12: real feed types. Replaces the SPEC 06 mock data (app/data/feed.ts):
// posts live in the DB now and the feed server component maps rows to these
// shapes (app/(app)/staff/page.tsx). No generated Database types yet — same
// approach as SPEC 09/10.
import type { Child } from "@/app/data/children";

export type PostType =
  | "meal"
  | "nap"
  | "activity"
  | "achievement"
  | "mood"
  | "photo"
  | "announcement";

// The post's author is the staff user who published it (SPEC 12 decision),
// not a child like in the old mock. The avatar renders the initials fallback
// when there is no photo, as the chips do.
export interface PostAuthor {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  role: "admin" | "staff" | "parent";
}

export interface PostPhoto {
  id: string;
  // Signed URL for rendering (created per request in the feed; the DB row
  // stores the object path inside the post-photos bucket).
  url: string;
  position: number;
}

export interface Post {
  id: string;
  author: PostAuthor;
  type: PostType;
  body: string;
  publishedAt: string; // ISO timestamp
  children: Child[]; // tagged children; announcements cover the whole daycare
  photos: PostPhoto[];
  isOwn: boolean; // author.id === current user
  canDelete: boolean; // author or admin of the author's daycare
  // "familias de X, Y y Z" / "toda la guardería" — derived from the tagged
  // children by the feed server component (it knows the daycare's totals).
  audience: string;
}

// Light child shape for the PARA chips of the publish modal. The actions
// re-validate everything server-side (tags and photo consent, SPEC 12).
export interface PostTargetChild {
  id: string;
  name: string;
  initials: string;
  avatarBackgroundColor: string;
  avatarTextColor: string;
  photoConsent: boolean;
}

// The new-post modal's TIPO pills (pastel colors from the comp) — also the
// source for the feed badges (see PostCard's POST_TYPE_BADGE).
export const POST_TYPES: Array<{
  key: PostType;
  label: string;
  bg: string;
  text: string;
}> = [
  { key: "meal", label: "Comida", bg: "#F7E7A6", text: "#9A7B1E" },
  { key: "nap", label: "Siesta", bg: "#E7DCF6", text: "#7B5FC0" },
  { key: "activity", label: "Actividad", bg: "#C7E7F1", text: "#2E89A6" },
  { key: "achievement", label: "Logro", bg: "#CFEBD8", text: "#3E9B6C" },
  { key: "mood", label: "Ánimo", bg: "#F9D2DE", text: "#C56486" },
  { key: "photo", label: "Foto", bg: "#FBD8CC", text: "#D9684A" },
  { key: "announcement", label: "Anuncio", bg: "#CCD8F4", text: "#4E72C8" },
];
