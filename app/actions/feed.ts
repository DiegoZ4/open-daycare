"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import { POST_TYPES, type PostType } from "@/app/types/feed";
import { createClient } from "@/utils/supabase/server";

// Real persistence (SPEC 12): posts/post_children/post_photos against
// Supabase with the authenticated server client — no service role. RLS
// scopes every write (posts_* policies) and the photos go to the private
// post-photos bucket, uploaded directly by the browser with the user's
// session at {daycare_id}/{post_id}/{position}.{ext}.
//
// Publish flow (create and edit share the mechanics, see the spec):
//  1. Server action validates (role, photo consent, limits) and inserts the
//     post (+ tags), returning the id and the upload paths.
//  2. The client uploads the files to Storage at those paths.
//  3. attachPhotos inserts the post_photos rows.
//  4. On any failure the client compensates: it removes the uploaded files
//     and, on create, the whole post (deletePost does both).

export interface NewPostInput {
  childIds: string[]; // empty if allDaycare
  allDaycare: boolean; // tags every active child of the daycare
  type: PostType;
  text: string; // required, max 2000 chars
  photoFiles: { name: string; type: string }[]; // metadata; the bytes are uploaded by the client
}

const MAX_PHOTOS = 4;
const MAX_TEXT = 2000;

// Context for every action: the authenticated server client + the logged-in
// user's row from public.users (role + daycare). users has no email column
// and the row exists via the handle_new_user trigger (SPEC 09).
type StaffContext = {
  supabase: ReturnType<typeof createClient>;
  userId: string;
  role: "admin" | "staff" | "parent";
  daycareId: string;
};

async function getStaffContext(): Promise<StaffContext> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Tenés que estar logueado.");

  const { data, error } = await supabase
    .from("users")
    .select("role, daycare_id")
    .eq("id", user.id)
    .single();
  if (error || !data) {
    console.error("[feed] users query failed:", error);
    throw new Error("No se pudo verificar tu usuario.");
  }

  return {
    supabase,
    userId: user.id,
    role: data.role,
    daycareId: data.daycare_id,
  };
}

// Active children of the daycare (the tagging universe). children has no
// daycare_id: it derives through its room (SPEC 10 model).
type DaycareChild = { id: string; full_name: string; photo_consent: boolean };

async function getDaycareChildren(
  supabase: StaffContext["supabase"],
  daycareId: string,
): Promise<DaycareChild[]> {
  const { data, error } = await supabase
    .from("children")
    .select("id, full_name, photo_consent, rooms!inner(daycare_id)")
    .eq("status", "active")
    .eq("rooms.daycare_id", daycareId)
    .order("full_name");

  if (error) {
    console.error("[feed] children query failed:", error);
    throw new Error("No se pudo leer la lista de niños.");
  }
  return (data ?? []) as DaycareChild[];
}

function assertStaffRole(role: StaffContext["role"]): void {
  if (role === "parent") {
    throw new Error("Solo el staff puede publicar.");
  }
}

function assertValidType(type: PostType): void {
  if (!POST_TYPES.some((candidate) => candidate.key === type)) {
    throw new Error("Elegí un tipo de publicación.");
  }
}

function validatedBody(text: string): string {
  const body = text.trim();
  if (!body) throw new Error("La descripción es obligatoria.");
  if (body.length > MAX_TEXT) {
    throw new Error("La descripción no puede superar los 2000 caracteres.");
  }
  return body;
}

/** Resolves the tagged set from the input, or throws the PARA error. */
async function resolveTaggedChildren(
  supabase: StaffContext["supabase"],
  daycareId: string,
  input: NewPostInput,
): Promise<DaycareChild[]> {
  const activeChildren = await getDaycareChildren(supabase, daycareId);
  // "Toda la guardería" tags every active child (room_id stays null, SPEC 12).
  const tagged = input.allDaycare
    ? activeChildren
    : activeChildren.filter((child) => input.childIds.includes(child.id));
  if (!input.allDaycare && tagged.length === 0) {
    throw new Error("Elegí al menos un destinatario.");
  }
  // Unknown childIds (other daycare/archived) are silently dropped.
  return tagged;
}

/** Hard photo-consent block: any tagged child without consent forbids photos. */
function assertPhotoConsent(tagged: DaycareChild[], photoCount: number): void {
  if (photoCount === 0) return;
  const blocked = tagged.filter((child) => !child.photo_consent);
  if (blocked.length > 0) {
    throw new Error(
      `No podés publicar fotos: ${blocked
        .map((child) => child.full_name)
        .join(", ")} no tiene consentimiento de fotos.`,
    );
  }
}

/** File extension for the Storage path: from the name, else from the MIME. */
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/avif": "avif",
};

function extensionFor(file: { name: string; type: string }): string {
  const fromName = file.name.includes(".")
    ? file.name.split(".").pop()
    : undefined;
  const ext = (fromName || EXT_BY_MIME[file.type] || "jpg")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 8);
  return ext || "jpg";
}

/**
 * Inserts the post (+ its tags) and returns the id plus the Storage paths
 * the client must upload the files to. Nothing here touches the files: the
 * browser uploads them next (steps 2–3 of the flow). If the tag insert
 * fails, the post row is deleted — no half-created posts.
 */
export async function createPost(
  input: NewPostInput,
): Promise<{ postId: string; uploadPaths: string[] }> {
  const { supabase, userId, role, daycareId } = await getStaffContext();
  assertStaffRole(role);

  const body = validatedBody(input.text);
  assertValidType(input.type);
  if (input.photoFiles.length > MAX_PHOTOS) {
    throw new Error("Podés agregar hasta 4 fotos.");
  }

  const tagged = await resolveTaggedChildren(supabase, daycareId, input);
  assertPhotoConsent(tagged, input.photoFiles.length);

  const { data: post, error: postError } = await supabase
    .from("posts")
    .insert({
      author_id: userId,
      room_id: null,
      type: input.type,
      title: null,
      body,
    })
    .select("id")
    .single();
  if (postError || !post) {
    console.error("[createPost] post insert failed:", postError);
    throw new Error("No se pudo crear la publicación.");
  }

  if (tagged.length > 0) {
    const { error: tagError } = await supabase
      .from("post_children")
      .insert(tagged.map((child) => ({ post_id: post.id, child_id: child.id })));
    if (tagError) {
      // Compensate: the author can delete its own row (RLS delete policy).
      await supabase.from("posts").delete().eq("id", post.id);
      console.error("[createPost] tag insert failed:", tagError);
      throw new Error("No se pudo crear la publicación.");
    }
  }

  const uploadPaths = input.photoFiles.map(
    (file, index) => `${daycareId}/${post.id}/${index}.${extensionFor(file)}`,
  );

  revalidatePath("/staff");
  revalidatePath("/family");
  return { postId: post.id, uploadPaths };
}

/**
 * Inserts the post_photos rows after the client uploaded the files to the
 * paths createPost returned. Each path is validated against the caller's
 * own prefix (RLS would reject anything else anyway). Call this only with
 * files that made it to Storage — the modal retries or compensates on
 * partial failures.
 */
export async function attachPhotos(
  postId: string,
  uploads: { path: string; position: number }[],
): Promise<void> {
  const { supabase, role, daycareId } = await getStaffContext();
  assertStaffRole(role);

  if (uploads.length > MAX_PHOTOS) {
    throw new Error("Podés agregar hasta 4 fotos.");
  }
  const prefix = `${daycareId}/${postId}/`;
  for (const upload of uploads) {
    if (!upload.path.startsWith(prefix)) {
      throw new Error("La ruta de la foto no es válida.");
    }
  }

  const { error } = await supabase.from("post_photos").insert(
    uploads.map((upload) => ({
      post_id: postId,
      url: upload.path,
      position: upload.position,
    })),
  );
  if (error) {
    console.error("[attachPhotos] insert failed:", error);
    throw new Error("No se pudieron guardar las fotos.");
  }

  revalidatePath("/staff");
  revalidatePath("/family");
}

/**
 * Author-only edit (admins can delete others' posts but not edit them,
 * SPEC 12). Rewrites type/body, syncs tags and photos: removes the dropped
 * photos (row + file in Storage), renumbers the kept ones and returns the
 * upload paths for the new files (the client uploads and calls attachPhotos).
 */
export async function updatePost(
  postId: string,
  input: NewPostInput,
  keptPhotoIds: string[],
): Promise<{ uploadPaths: string[] }> {
  const { supabase, userId, role, daycareId } = await getStaffContext();
  assertStaffRole(role);

  const body = validatedBody(input.text);
  assertValidType(input.type);
  if (keptPhotoIds.length + input.photoFiles.length > MAX_PHOTOS) {
    throw new Error("Podés agregar hasta 4 fotos.");
  }

  const { data: post } = await supabase
    .from("posts")
    .select("author_id")
    .eq("id", postId)
    .maybeSingle();
  if (!post) {
    throw new Error("La publicación no existe o no tenés permiso para editarla.");
  }
  if (post.author_id !== userId) {
    throw new Error("Solo el autor puede editar la publicación.");
  }

  const tagged = await resolveTaggedChildren(supabase, daycareId, input);
  assertPhotoConsent(tagged, keptPhotoIds.length + input.photoFiles.length);

  const { error: updateError } = await supabase
    .from("posts")
    .update({ type: input.type, body })
    .eq("id", postId);
  if (updateError) {
    console.error("[updatePost] post update failed:", updateError);
    throw new Error("No se pudo actualizar la publicación.");
  }

  // Photo sync. The existing rows (url = the object path in Storage) tell
  // apart the kept ones from the dropped ones.
  const { data: existingPhotos, error: photosError } = await supabase
    .from("post_photos")
    .select("id, url, created_at")
    .eq("post_id", postId)
    .order("created_at", { ascending: true });
  if (photosError) {
    console.error("[updatePost] photos query failed:", photosError);
    throw new Error("No se pudo actualizar la publicación.");
  }
  const keptSet = new Set(keptPhotoIds);
  const keptList = (existingPhotos ?? []).filter((photo) =>
    keptSet.has(photo.id),
  );
  const removedPhotos = (existingPhotos ?? []).filter(
    (photo) => !keptSet.has(photo.id),
  );

  if (removedPhotos.length > 0) {
    // Row first, then the file: a failed file removal only leaves an
    // invisible orphan, not a broken photo in the feed.
    const { error: deleteError } = await supabase
      .from("post_photos")
      .delete()
      .eq("post_id", postId)
      .in("id", removedPhotos.map((photo) => photo.id));
    if (deleteError) {
      console.error("[updatePost] photo row delete failed:", deleteError);
      throw new Error("No se pudo actualizar la publicación.");
    }
    const { error: removeError } = await supabase
      .storage.from("post-photos")
      .remove(removedPhotos.map((photo) => photo.url));
    if (removeError) {
      console.error("[updatePost] storage remove failed:", removeError);
    }
  }

  // Renumber the kept photos 0..k-1 so the new ones never collide.
  for (let index = 0; index < keptList.length; index += 1) {
    const { error } = await supabase
      .from("post_photos")
      .update({ position: index })
      .eq("id", keptList[index].id)
      .eq("post_id", postId);
    if (error) {
      console.error("[updatePost] photo renumber failed:", error);
      throw new Error("No se pudo actualizar la publicación.");
    }
  }

  // Tag sync: drop the untagged ones, add the new ones (upsert ignores the
  // rows that are already there).
  const taggedIds = tagged.map((child) => child.id);
  if (taggedIds.length === 0) {
    const { error } = await supabase
      .from("post_children")
      .delete()
      .eq("post_id", postId);
    if (error) {
      console.error("[updatePost] tag sync failed:", error);
      throw new Error("No se pudo actualizar la publicación.");
    }
  } else {
    const { error: deleteError } = await supabase
      .from("post_children")
      .delete()
      .eq("post_id", postId)
      .not("child_id", "in", `(${taggedIds.join(",")})`);
    if (deleteError) {
      console.error("[updatePost] tag sync failed:", deleteError);
      throw new Error("No se pudo actualizar la publicación.");
    }
    const { error: upsertError } = await supabase
      .from("post_children")
      .upsert(
        taggedIds.map((childId) => ({ post_id: postId, child_id: childId })),
        { onConflict: "post_id,child_id", ignoreDuplicates: true },
      );
    if (upsertError) {
      console.error("[updatePost] tag sync failed:", upsertError);
      throw new Error("No se pudo actualizar la publicación.");
    }
  }

  const newBase = keptList.length;
  const uploadPaths = input.photoFiles.map(
    (file, index) =>
      `${daycareId}/${postId}/${newBase + index}.${extensionFor(file)}`,
  );

  revalidatePath("/staff");
  revalidatePath("/family");
  return { uploadPaths };
}

/**
 * Physical delete (author or admin of the author's daycare — RLS enforces
 * it): the row cascades to post_children/post_photos, and the post's files
 * are removed from Storage with the active session.
 */
export async function deletePost(postId: string): Promise<void> {
  const { supabase, userId, role, daycareId } = await getStaffContext();

  const { data: post } = await supabase
    .from("posts")
    .select("author_id")
    .eq("id", postId)
    .maybeSingle();
  if (!post) {
    throw new Error("La publicación no existe o no tenés permiso para borrarla.");
  }
  const isAuthor = post.author_id === userId;
  if (!isAuthor && role !== "admin") {
    throw new Error("Solo el autor o un admin puede borrar la publicación.");
  }

  // List the post's prefix and remove the files BEFORE deleting the row:
  // the Storage delete policy requires the post to still exist at
  // {daycare}/{post}/... (post_in_daycare_path), so deleting the row first
  // would make RLS silently drop 0 objects while the API reports success.
  const prefix = `${daycareId}/${postId}`;
  const { data: objects, error: listError } = await supabase.storage
    .from("post-photos")
    .list(prefix, { limit: 100 });
  if (listError) {
    console.error("[deletePost] storage list failed:", listError);
  }
  const paths = (objects ?? [])
    .filter((object) => object.name)
    .map((object) => `${prefix}/${object.name}`);

  if (paths.length > 0) {
    const { error: removeError } = await supabase.storage
      .from("post-photos")
      .remove(paths);
    if (removeError) {
      console.error("[deletePost] storage remove failed:", removeError);
    }
  }

  const { error: deleteError } = await supabase
    .from("posts")
    .delete()
    .eq("id", postId);
  if (deleteError) {
    console.error("[deletePost] delete failed:", deleteError);
    throw new Error("No se pudo borrar la publicación.");
  }

  revalidatePath("/staff");
  revalidatePath("/family");
}
