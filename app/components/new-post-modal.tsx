"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { attachPhotos, createPost, deletePost, updatePost } from "@/app/actions/feed";
import { createClient } from "@/utils/supabase/client";
import {
  POST_TYPES,
  type PostTargetChild,
  type PostType,
} from "@/app/types/feed";

const LABEL_CLASS = "block text-[12px] font-extrabold tracking-[0.7px] text-[#94887B] mb-[10px]";
const ERROR_CLASS = "mt-[6px] mb-0 text-[12.5px] font-bold text-[#D9583C]";
const MAX_PHOTOS = 4;
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per photo (SPEC 12)

interface FormErrors {
  para?: string;
  tipo?: string;
  text?: string;
}

// A photo in the modal. Existing ones (edit mode) carry their post_photos id
// and a signed URL for the preview; newly picked ones carry the File — the
// browser uploads it after the server action returns the paths (SPEC 12,
// flow steps 2–3).
interface ModalPhoto {
  id: string; // existing: DB id; new: local uuid
  url: string; // signed URL (existing) or local object URL (new)
  file?: File; // set only for newly picked photos
}

/** Preloaded data when the modal opens in edit mode (SPEC 12). */
export interface EditablePost {
  id: string;
  type: PostType;
  body: string;
  childIds: string[];
  photos: { id: string; url: string }[];
}

export interface NewPostModalProps {
  targetChildren: PostTargetChild[];
  initialPost?: EditablePost;
  onClose: () => void;
}

export function NewPostModal({ targetChildren, initialPost, onClose }: NewPostModalProps) {
  // Stale childIds (a tagged child that left the daycare) are dropped: the
  // chips list is the source of truth for the tagging universe.
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    if (!initialPost) return [];
    const known = new Set(targetChildren.map((child) => child.id));
    return initialPost.childIds.filter((id) => known.has(id));
  });
  const [type, setType] = useState<PostType | null>(initialPost?.type ?? null);
  const [text, setText] = useState(initialPost?.body ?? "");
  const [photos, setPhotos] = useState<ModalPhoto[]>(
    () =>
      initialPost?.photos.map((photo) => ({
        id: photo.id,
        url: photo.url,
      })) ?? [],
  );
  const [photoLimitError, setPhotoLimitError] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);
  // dragenter/leave fire for nested elements; a counter avoids flicker.
  const dragDepth = useRef(0);
  // Object URLs of the new-photo previews, revoked when the modal goes away.
  const photoUrlsRef = useRef<string[]>([]);

  // Esc closes the modal, discarding whatever was typed.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    // Capture the holder so the cleanup revokes every URL created while the
    // modal was open (previews are local object URLs, SPEC 12).
    const urls = photoUrlsRef;
    return () => {
      for (const url of urls.current) URL.revokeObjectURL(url);
    };
  }, []);

  const allSelected = targetChildren.length > 0 && selectedIds.length === targetChildren.length;

  function toggleChild(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((candidate) => candidate !== id) : [...current, id],
    );
    clearError("para");
  }

  function toggleAllDaycare() {
    setSelectedIds(allSelected ? [] : targetChildren.map((child) => child.id));
    clearError("para");
  }

  function clearError(field: keyof FormErrors) {
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function addFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList).filter((file) => file.type.startsWith("image/"));
    if (files.length === 0) return;

    const remaining = MAX_PHOTOS - photos.length;
    const valid = files.filter((file) => file.size <= MAX_FILE_BYTES);

    // Both limits speak Spanish (SPEC 12): size wins when both apply.
    if (valid.length < files.length) {
      setPhotoLimitError("La foto supera los 5 MB.");
    } else if (files.length > remaining || remaining <= 0) {
      setPhotoLimitError("Podés agregar hasta 4 fotos.");
    } else {
      setPhotoLimitError(null);
    }

    const accepted = valid.slice(0, Math.max(remaining, 0));
    if (accepted.length === 0) return;

    const newPhotos: ModalPhoto[] = accepted.map((file) => {
      const url = URL.createObjectURL(file);
      photoUrlsRef.current.push(url);
      return { id: crypto.randomUUID(), file, url };
    });
    setPhotos((current) => [...current, ...newPhotos]);
  }

  function removePhoto(id: string) {
    setPhotos((current) => current.filter((photo) => photo.id !== id));
    setPhotoLimitError(null);
  }

  /**
   * Direct upload of the newly picked files, one per path, and the
   * post_photos rows afterwards. `uploaded` fills up as files reach
   * Storage, so the caller can remove them on any failure (SPEC 12 flow
   * step 4) — including an attachPhotos failure.
   */
  async function uploadNewPhotos(
    postId: string,
    uploadPaths: string[],
    newPhotos: (ModalPhoto & { file: File })[],
    positionBase: number,
    uploaded: { path: string; position: number }[],
  ): Promise<void> {
    const supabase = createClient();
    for (const [index, photo] of newPhotos.entries()) {
      const { error } = await supabase.storage
        .from("post-photos")
        .upload(uploadPaths[index], photo.file, {
          contentType: photo.file.type,
        });
      if (error) throw error;
      uploaded.push({ path: uploadPaths[index], position: positionBase + index });
    }
    await attachPhotos(postId, uploaded);
  }

  function handlePublish() {
    const nextErrors: FormErrors = {
      para: selectedIds.length > 0 ? undefined : "Elegí al menos un destinatario.",
      tipo: type ? undefined : "Elegí un tipo de publicación.",
      text: text.trim() ? undefined : "La descripción es obligatoria.",
    };
    if (nextErrors.para || nextErrors.tipo || nextErrors.text) {
      setErrors(nextErrors);
      return;
    }

    // Client-side echo of the server's hard photo-consent block (the action
    // re-validates it, SPEC 12): photos (existing kept + new) + a tagged
    // child without consent must not reach the publish flow at all.
    const willTag = allSelected
      ? targetChildren
      : targetChildren.filter((child) => selectedIds.includes(child.id));
    const noConsent = willTag.filter((child) => !child.photoConsent);
    if (photos.length > 0 && noConsent.length > 0) {
      const names = noConsent.map((child) => child.name).join(", ");
      setPublishError(
        noConsent.length === 1
          ? `No podés publicar fotos: ${names} no tiene consentimiento de fotos.`
          : `No podés publicar fotos: ${names} no tienen consentimiento de fotos.`,
      );
      return;
    }

    setPublishError(null);
    startTransition(async () => {
      try {
        if (initialPost) {
          await publishEdit(initialPost);
        } else {
          await publishCreate();
        }
        onClose();
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "No se pudo publicar la publicación.";
        setPublishError(message);
      }
    });
  }

  async function publishCreate() {
    const files = photos as (ModalPhoto & { file: File })[];
    const uploaded: { path: string; position: number }[] = [];
    let postId: string | null = null;
    try {
      const { postId: createdId, uploadPaths } = await createPost({
        childIds: selectedIds,
        allDaycare: allSelected,
        type: type as PostType,
        text,
        photoFiles: files.map((photo) => ({
          name: photo.file.name,
          type: photo.file.type,
        })),
      });
      postId = createdId;

      await uploadNewPhotos(postId, uploadPaths, files, 0, uploaded);
    } catch (error) {
      // Compensate (SPEC 12, flow step 4): once the post row exists, any
      // failure removes it again — deletePost also clears the files already
      // uploaded to the post's prefix. No orphans, no half posts.
      if (postId) {
        try {
          await deletePost(postId);
        } catch (cleanupError) {
          console.error("[publishCreate] cleanup failed:", cleanupError);
        }
      }
      throw error;
    }
  }

  async function publishEdit(initialPost: EditablePost) {
    // Kept photos are the ones without a fresh File; new ones ride in order
    // after them (the action renumbers the kept ones first).
    const keptPhotoIds = photos.filter((photo) => !photo.file).map((photo) => photo.id);
    const newPhotos = photos.filter(
      (photo): photo is ModalPhoto & { file: File } => Boolean(photo.file),
    );
    const supabase = createClient();
    const uploaded: { path: string; position: number }[] = [];
    try {
      const { uploadPaths } = await updatePost(
        initialPost.id,
        {
          childIds: selectedIds,
          allDaycare: allSelected,
          type: type as PostType,
          text,
          photoFiles: newPhotos.map((photo) => ({
            name: photo.file.name,
            type: photo.file.type,
          })),
        },
        keptPhotoIds,
      );

      await uploadNewPhotos(
        initialPost.id,
        uploadPaths,
        newPhotos,
        keptPhotoIds.length,
        uploaded,
      );
    } catch (error) {
      // Edit compensation: the post itself is already updated, so only the
      // files this attempt uploaded get removed — the kept photos stay.
      if (uploaded.length > 0) {
        try {
          await supabase.storage
            .from("post-photos")
            .remove(uploaded.map((upload) => upload.path));
        } catch (cleanupError) {
          console.error("[publishEdit] cleanup failed:", cleanupError);
        }
      }
      throw error;
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto py-4 px-6"
      style={{ backgroundColor: "rgba(63, 54, 46, 0.5)" }}
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-post-modal-title"
        className="w-full max-w-[580px] shrink-0 bg-[#FBF4EC] border border-[#ECE0D0] rounded-[24px] shadow-[0_20px_50px_-24px_rgba(63,54,46,0.35)] max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <div className="flex items-center justify-between py-5 px-[26px] border-b border-[#ECE0D0]">
          <button
            type="button"
            onClick={onClose}
            className="text-[#94887B] font-bold text-[15px] cursor-pointer"
          >
            Cancelar
          </button>
          <span
            id="new-post-modal-title"
            className="font-display font-semibold text-[18px] text-[#3F362E]"
          >
            {initialPost ? "Editar publicación" : "Nueva publicación"}
          </span>
          <button
            type="button"
            onClick={handlePublish}
            disabled={pending}
            className="text-[#D9583C] font-extrabold text-[15px] disabled:opacity-60 cursor-pointer"
          >
            {initialPost ? "Guardar" : "Publicar"}
          </button>
        </div>

        <div className="p-6 px-[26px]">
          {publishError ? (
            <p className={`${ERROR_CLASS} mb-[14px]`} role="alert">
              {publishError}
            </p>
          ) : null}

          <div
            className={`mb-[22px] rounded-[14px] ${
              errors.para ? "border border-[#D9583C] p-3" : ""
            }`}
          >
            <div className={LABEL_CLASS}>PARA</div>
            <div className="flex flex-wrap gap-[9px]">
              {targetChildren.map((child) => {
                const selected = selectedIds.includes(child.id);
                return (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => toggleChild(child.id)}
                    className={`flex items-center gap-2 py-[6px] pr-[14px] pl-[6px] rounded-full font-bold text-[14px] border-[1.5px] cursor-pointer ${
                      selected
                        ? "border-[#3F362E] bg-[#3F362E] text-white"
                        : "border-[#ECE0D0] bg-[#FFFDF9] text-[#6E6359]"
                    }`}
                  >
                    <span
                      className="flex items-center justify-center w-[26px] h-[26px] rounded-full font-display font-semibold text-[13px]"
                      style={{
                        backgroundColor: child.avatarBackgroundColor,
                        color: child.avatarTextColor,
                      }}
                    >
                      {child.initials}
                    </span>
                    {child.name.split(" ")[0] ?? child.name}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={toggleAllDaycare}
                className={`py-[6px] px-4 rounded-full font-bold text-[14px] border-[1.5px] cursor-pointer ${
                  allSelected
                    ? "border-[#3F362E] bg-[#3F362E] text-white"
                    : "border-[#ECE0D0] bg-[#FFFDF9] text-[#6E6359]"
                }`}
              >
                Toda la guardería
              </button>
            </div>
            {errors.para ? <p className={ERROR_CLASS}>{errors.para}</p> : null}
          </div>

          <div
            className={`mb-[22px] rounded-[14px] ${
              errors.tipo ? "border border-[#D9583C] p-3" : ""
            }`}
          >
            <div className={LABEL_CLASS}>TIPO</div>
            <div className="flex flex-wrap gap-[9px]">
              {POST_TYPES.map((postType) => {
                const selected = type === postType.key;
                return (
                  <button
                    key={postType.key}
                    type="button"
                    onClick={() => {
                      setType(postType.key);
                      clearError("tipo");
                    }}
                    style={selected ? undefined : { backgroundColor: postType.bg, color: postType.text }}
                    className={`py-2 px-4 rounded-full font-extrabold text-[13.5px] cursor-pointer ${
                      selected ? "bg-[#3F362E] text-white" : ""
                    }`}
                  >
                    {postType.label}
                  </button>
                );
              })}
            </div>
            {errors.tipo ? <p className={ERROR_CLASS}>{errors.tipo}</p> : null}
          </div>

          <div className="mb-[22px]">
            <label htmlFor="post-text" className={LABEL_CLASS}>
              DESCRIPCIÓN
            </label>
            <textarea
              id="post-text"
              placeholder="Contá cómo le fue hoy…"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                clearError("text");
              }}
              className={`w-full min-h-[120px] resize-y py-[14px] px-4 rounded-[14px] border-[1.5px] bg-white text-[15px] text-[#3F362E] leading-[1.5] ${
                errors.text ? "border-[#D9583C]" : "border-[#EADFD0]"
              }`}
            />
            {errors.text ? <p className={ERROR_CLASS}>{errors.text}</p> : null}
          </div>

          <div>
            <div className={LABEL_CLASS}>FOTOS</div>
            {/* Drop zone: thumbs + "Agregar" tile. dragenter/leave counter
                keeps the highlight stable over nested elements. In edit mode
                existing photos show their signed URL and quitting one only
                unselects it — the action removes row + file on save. */}
            <div
              className="flex flex-wrap gap-3"
              onDragEnter={(event) => {
                event.preventDefault();
                dragDepth.current += 1;
                setDragging(true);
              }}
              onDragLeave={(event) => {
                event.preventDefault();
                dragDepth.current -= 1;
                if (dragDepth.current === 0) setDragging(false);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                dragDepth.current = 0;
                setDragging(false);
                addFiles(event.dataTransfer.files);
              }}
            >
              {photos.map((photo, index) => (
                <div
                  key={photo.id}
                  className="relative w-24 h-24 rounded-[14px] border border-[#ECE0D0] overflow-hidden bg-[#F4ECE1]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.url}
                    alt={`Foto ${index + 1} de la publicación`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => removePhoto(photo.id)}
                    aria-label={`Quitar foto ${index + 1}`}
                    className="absolute top-1 right-1 flex items-center justify-center w-[20px] h-[20px] rounded-full bg-white/90 text-[#3F362E] cursor-pointer"
                  >
                    <svg
                      width="11"
                      height="11"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`flex flex-col items-center justify-center gap-[6px] w-24 h-24 rounded-[14px] border-[1.5px] border-dashed bg-[#F4ECE1] text-[#B0A290] cursor-pointer ${
                    dragging ? "border-[#C5503A]" : "border-[#DBCDBA]"
                  }`}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#C5503A"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span className="text-[12px]">Agregar</span>
                </button>
              ) : null}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              tabIndex={-1}
              // sr-only (not display:none): some browsers ignore a programmatic
              // .click() on a display:none file input, so the "Agregar" tile
              // would never open the picker.
              className="sr-only"
              aria-label="Agregar fotos"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = ""; // allows re-selecting the same file
              }}
            />
            {photoLimitError ? <p className={ERROR_CLASS}>{photoLimitError}</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
