import { formatFeedTimeES } from "@/app/lib/date";
import { PostActions } from "@/app/components/post-actions";
import type { Post, PostTargetChild, PostType } from "@/app/types/feed";

const POST_TYPE_BADGE: Record<
  PostType,
  { label: string; backgroundColor: string; textColor: string }
> = {
  meal: { label: "COMIDA", backgroundColor: "#F7E7A6", textColor: "#9A7B1E" },
  nap: { label: "SIESTA", backgroundColor: "#E7DCF6", textColor: "#7B5FC0" },
  activity: { label: "ACTIVIDAD", backgroundColor: "#C7E7F1", textColor: "#2E89A6" },
  achievement: { label: "LOGRO", backgroundColor: "#CFEBD8", textColor: "#3E9B6C" },
  mood: { label: "ÁNIMO", backgroundColor: "#F9D2DE", textColor: "#C56486" },
  photo: { label: "FOTO", backgroundColor: "#FBD8CC", textColor: "#D9684A" },
  announcement: { label: "ANUNCIO", backgroundColor: "#CCD8F4", textColor: "#4E72C8" },
};

// Staff avatars render like the sidebar's: photo, else initials over coral
// (SPEC 12: the author is the staff user who published the post — the
// mock's child/megaphone authors are gone).
function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join("");
}

export function PostCard({
  post,
  targetChildren,
}: {
  post: Post;
  targetChildren: PostTargetChild[];
}) {
  const badge = POST_TYPE_BADGE[post.type];

  return (
    <article className="bg-[#FFFDF9] border border-[#ECE0D0] rounded-[20px] py-5 px-[22px] shadow-[0_4px_16px_-12px_rgba(120,90,60,0.5)]">
      <header className="flex items-center gap-3 mb-[14px]">
        {post.author.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={post.author.avatarUrl}
            alt={post.author.fullName}
            className="shrink-0 w-11 h-11 rounded-full object-cover"
          />
        ) : (
          <div className="flex items-center justify-center shrink-0 w-11 h-11 rounded-full bg-[#F2937A] font-display font-semibold text-[17px] text-white">
            {initialsOf(post.author.fullName)}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="font-display font-semibold text-[16.5px] text-[#3F362E]">
            {post.author.fullName}
          </div>
          <div className="text-[12.5px] text-[#A89A8B]">
            {formatFeedTimeES(post.publishedAt)}
            {post.isOwn ? " · publicado por vos" : ""}
          </div>
        </div>
        <div
          className="flex items-center gap-[7px] py-[6px] px-3 rounded-full"
          style={{ backgroundColor: badge.backgroundColor }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: badge.textColor }}
          />
          <span
            className="text-[12px] font-extrabold tracking-[0.5px]"
            style={{ color: badge.textColor }}
          >
            {badge.label}
          </span>
        </div>
      </header>
      <div className="mb-[10px] text-[12.5px] text-[#A89A8B]">Para: {post.audience}</div>
      <p className="text-[15.5px] leading-[1.55] text-[#4A4038]">{post.body}</p>
      {post.photos.length > 0 ? (
        // Real photos from Storage: 1 → wide image, 2–4 → 2×2 grid.
        <div
          className={`mt-[14px] gap-[10px] ${
            post.photos.length === 1 ? "grid" : "grid grid-cols-2"
          }`}
        >
          {post.photos.map((photo) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={photo.id}
              src={photo.url}
              alt="Foto de la publicación"
              className="w-full rounded-[16px] border border-[#ECE0D0] object-cover h-[200px]"
            />
          ))}
        </div>
      ) : null}
      <footer className="mt-4 pt-[14px] border-t border-[#F0E6D8] flex items-center gap-[18px]">
        <span className="flex items-center gap-[7px] text-[#E0654A] font-bold text-[14px]">
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="#E0654A"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z" />
          </svg>
          {/* Reactions/comments come with their own spec; honest zeros (SPEC 12). */}
          0
        </span>
        <span className="flex items-center gap-[7px] text-[#94887B] font-bold text-[14px]">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z" />
          </svg>
          0
        </span>
        <span className="flex-1" />
        {/* Edit (author) and delete (author/admin) — client actions, SPEC 12. */}
        <PostActions post={post} targetChildren={targetChildren} />
      </footer>
    </article>
  );
}
