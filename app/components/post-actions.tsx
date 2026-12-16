"use client";

import { useState, useTransition } from "react";
import { deletePost } from "@/app/actions/feed";
import { NewPostModal, type EditablePost } from "@/app/components/new-post-modal";
import type { Post, PostTargetChild } from "@/app/types/feed";

// Footer actions of a post card (SPEC 12): "Editar" opens the publish modal
// preloaded (author only), "Borrar" asks for confirmation first (author or
// admin — the flags already arrive computed from the feed).
export function PostActions({
  post,
  targetChildren,
}: {
  post: Post;
  targetChildren: PostTargetChild[];
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!post.isOwn && !post.canDelete) return null;

  const editablePost: EditablePost = {
    id: post.id,
    type: post.type,
    body: post.body,
    childIds: post.children.map((child) => child.id),
    photos: post.photos.map((photo) => ({ id: photo.id, url: photo.url })),
  };

  function confirmDelete() {
    startTransition(async () => {
      try {
        await deletePost(post.id);
        // revalidatePath("/") in the action drops the card from the feed.
        setConfirming(false);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "No se pudo borrar la publicación.";
        setDeleteError(message);
      }
    });
  }

  return (
    <>
      {post.isOwn ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-[#C5503A] font-extrabold text-[14px] cursor-pointer"
        >
          Editar
        </button>
      ) : null}
      {post.canDelete ? (
        <button
          type="button"
          onClick={() => {
            setDeleteError(null);
            setConfirming(true);
          }}
          className="text-[#94887B] font-extrabold text-[14px] cursor-pointer"
        >
          Borrar
        </button>
      ) : null}

      {editing ? (
        <NewPostModal
          targetChildren={targetChildren}
          initialPost={editablePost}
          onClose={() => setEditing(false)}
        />
      ) : null}

      {confirming ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto py-4 px-6"
          style={{ backgroundColor: "rgba(63, 54, 46, 0.5)" }}
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirming(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-post-modal-title"
            className="w-full max-w-[420px] shrink-0 bg-[#FBF4EC] border border-[#ECE0D0] rounded-[24px] shadow-[0_20px_50px_-24px_rgba(63,54,46,0.35)]"
          >
            <div className="p-6 px-[26px]">
              <p
                id="delete-post-modal-title"
                className="m-0 mb-[8px] font-display font-semibold text-[18px] text-[#3F362E]"
              >
                Borrar publicación
              </p>
              <p className="m-0 text-[14.5px] leading-[1.5] text-[#6E6359]">
                ¿Seguro que querés borrar esta publicación? Se borran también
                sus fotos.
              </p>
              {deleteError ? (
                <p className="mt-[10px] mb-0 text-[12.5px] font-bold text-[#D9583C]" role="alert">
                  {deleteError}
                </p>
              ) : null}
            </div>
            <div className="flex items-center justify-between py-4 px-[26px] border-t border-[#ECE0D0]">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="text-[#94887B] font-bold text-[15px] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={pending}
                className="text-[#D9583C] font-extrabold text-[15px] disabled:opacity-60 cursor-pointer"
              >
                Borrar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
