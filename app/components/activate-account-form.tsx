"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { avatarForIndex } from "@/app/data/children";
import { createClient } from "@/utils/supabase/client";

// Real registration (SPEC 11): the parent validates the invitation code
// (RPC, anonymous) and signs up. Two phases because the comp's child card
// ("Te invitaron a seguir a…") can only render once the code resolves.

const inputClass =
  "w-full py-[14px] px-4 rounded-[14px] border-[1.5px] bg-white text-[15px] text-[#3F362E]";
const labelClass = "mb-2 text-[12px] font-bold tracking-[0.7px] text-[#94887B]";
const errorClass = "mt-[6px] text-[12.5px] font-bold text-[#D9583C]";

interface InvitationContext {
  invitationId: string;
  childId: string;
  childName: string;
  roomName: string;
  daycareId: string;
  invitedName: string;
  invitedEmail: string;
  relationship: string; // "mother" | "father" | "guardian"
}

// Same hash + palette as app/lib/children.ts (that module is server-only:
// it imports next/headers, so the client component reproduces the hash).
function paletteIndexForId(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) % 100000;
  }
  return hash;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ActivateAccountForm() {
  const router = useRouter();
  const [phase, setPhase] = useState<"code" | "details">("code");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The comp renders the authorization box checked (green) on open.
  const [photosAuthorized, setPhotosAuthorized] = useState(true);
  const [invitation, setInvitation] = useState<InvitationContext | null>(null);
  const [codeError, setCodeError] = useState<string | undefined>();
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function handleValidateCode() {
    setCodeError(undefined);
    const trimmed = code.trim();
    if (trimmed === "") {
      setCodeError("El código no es válido.");
      return;
    }

    setBusy(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("validate_invitation_by_code", {
      p_code: trimmed,
    });
    setBusy(false);

    if (error) {
      console.error("[activate-account] RPC error:", error);
      setCodeError("El código no es válido.");
      return;
    }

    const row = (data ?? [])[0] as
      | {
          invitation_id: string;
          child_id: string;
          child_full_name: string;
          room_name: string | null;
          daycare_id: string;
          invited_name: string;
          invited_email: string;
          relationship: string;
          invitation_state: string;
        }
      | undefined;

    if (!row) {
      setCodeError("El código no es válido.");
      return;
    }
    if (row.invitation_state === "expired") {
      setCodeError("El código venció. Pedile uno nuevo a la guardería.");
      return;
    }

    setInvitation({
      invitationId: row.invitation_id,
      childId: row.child_id,
      childName: row.child_full_name,
      roomName: row.room_name ?? "",
      daycareId: row.daycare_id,
      invitedName: row.invited_name,
      invitedEmail: row.invited_email,
      relationship: row.relationship,
    });
    setEmail(row.invited_email);
    setPhase("details");
  }

  async function handleActivate() {
    if (!invitation) return;

    setFormError(undefined);
    setEmailError(undefined);
    setPasswordError(undefined);

    const trimmedEmail = email.trim().toLowerCase();
    let hasError = false;
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError("El email no tiene un formato válido.");
      hasError = true;
    } else if (trimmedEmail !== invitation.invitedEmail.toLowerCase()) {
      setEmailError("Ese email no es el de la invitación.");
      hasError = true;
    }
    if (password.length < 6) {
      setPasswordError("La contraseña debe tener al menos 6 caracteres.");
      hasError = true;
    }
    if (hasError) return;

    setBusy(true);
    const supabase = createClient();

    // The trigger handle_new_user builds public.users from this metadata
    // (daycare_id, role, full_name) — verified in SPEC 11 step 3.
    const { data, error } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
      options: {
        data: {
          // The trigger handle_new_user builds public.users from this
          // metadata (daycare_id, role, full_name) — verified in step 3.
          daycare_id: invitation.daycareId,
          role: "parent",
          full_name: invitation.invitedName,
        },
      },
    });

    if (error || !data.user) {
      setBusy(false);
      console.error("[activate-account] signUp error:", error);
      const message = error?.message ?? "";
      if (message.toLowerCase().includes("already registered")) {
        setFormError("Ese email ya tiene una cuenta en OpenDayCare.");
      } else {
        setFormError("No se pudo activar la cuenta. Intentá de nuevo.");
      }
      return;
    }

    // Link the parent with the child (the insert policy only allows the
    // parent's own id). 23505 = already linked: treat as success.
    const { error: linkError } = await supabase.from("parent_children").insert({
      parent_id: data.user.id,
      child_id: invitation.childId,
      relationship: invitation.relationship,
    });
    if (linkError && linkError.code !== "23505") {
      setBusy(false);
      console.error("[activate-account] link error:", linkError);
      setFormError("No se pudo activar la cuenta. Intentá de nuevo.");
      return;
    }

    // Photo consent is child data; the parent has no children UPDATE policy
    // (SPEC 11 decision) so it goes through the definer RPC. Non-fatal.
    const { error: photoError } = await supabase.rpc("set_child_photo_consent", {
      p_child_id: invitation.childId,
      p_value: photosAuthorized,
    });
    if (photoError) {
      console.error("[activate-account] photo consent error:", photoError);
    }

    // Mark the invitation accepted. Non-fatal: the parent is registered and
    // linked; the duplicate check for new invites reads accepted rows, so a
    // failure here would let staff reinvite (the unique link protects).
    const { error: acceptError } = await supabase
      .from("invitations")
      .update({ status: "accepted", accepted_at: new Date().toISOString() })
      .eq("id", invitation.invitationId);
    if (acceptError) {
      console.error("[activate-account] accept error:", acceptError);
    }

    setBusy(false);
    // Logged in → "/" (SPEC 11 decision; familia-feed comes later).
    router.replace("/");
  }

  const avatar = avatarForIndex(
    paletteIndexForId(invitation?.childId ?? "0"),
  );

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FBF4EC] p-6 sm:p-10">
      <div className="w-full max-w-[440px]">
        <div className="mb-[22px] flex h-[58px] w-[58px] items-center justify-center rounded-[18px] bg-[linear-gradient(155deg,#F8C3A8,#F2937A)] shadow-[0_12px_26px_-10px_rgba(238,129,100,0.65)]">
          <svg
            width="30"
            height="30"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#fff"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </svg>
        </div>

        <h1 className="mb-2 font-display font-semibold text-[32px] leading-[1.15] text-[#3F362E]">
          Bienvenida a OpenDayCare
        </h1>
        <p className="mb-[26px] text-[15.5px] leading-[1.55] text-[#94887B]">
          {phase === "code"
            ? "Ingresá el código de invitación que te envió la guardería."
            : "Te invitaron a seguir el día de tu hijo. Creá tu contraseña para activar la cuenta."}
        </p>

        <div className={labelClass}>CÓDIGO DE INVITACIÓN</div>
        <input
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setCodeError(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") handleValidateCode();
          }}
          className={`${inputClass} mb-[18px] font-display font-bold text-[18px] tracking-[3px] ${
            codeError ? "border-[#D9583C]" : "border-[#EADFD0]"
          }`}
        />
        {codeError ? <p className={`${errorClass} mb-[12px]`}>{codeError}</p> : null}

        {invitation ? (
          <>
            {/* Child card from the comp: avatar + "Te invitaron a seguir a…" */}
            <div className="mb-[22px] flex items-center gap-[14px] rounded-[16px] border-[1.5px] border-[#EADFD0] bg-white px-4 py-[14px]">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-display font-semibold text-[19px]"
                style={{
                  backgroundColor: avatar.background,
                  color: avatar.text,
                }}
              >
                {invitation.childName.charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="text-[13px] text-[#94887B]">
                  Te invitaron a seguir a
                </div>
                <div className="font-display font-semibold text-[17px] text-[#3F362E]">
                  {invitation.childName} · Sala {invitation.roomName}
                </div>
              </div>
            </div>

            <div className={labelClass}>EMAIL</div>
            <input
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                setEmailError(undefined);
              }}
              className={`${inputClass} mb-[18px] ${
                emailError ? "border-[#D9583C]" : "border-[#EADFD0]"
              }`}
            />
            {emailError ? (
              <p className={`${errorClass} mb-[12px]`}>{emailError}</p>
            ) : null}

            <div className={labelClass}>CREAR CONTRASEÑA</div>
            <input
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setPasswordError(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleActivate();
              }}
              className={`${inputClass} mb-[18px] ${
                passwordError ? "border-[#D9583C]" : "border-[#EADFD0]"
              }`}
            />
            {passwordError ? (
              <p className={`${errorClass} mb-[12px]`}>{passwordError}</p>
            ) : null}

            {/* Authorization box (interactive now): updates the child's
                photo_consent on activation (SPEC 11 decision). */}
            <button
              type="button"
              onClick={() => setPhotosAuthorized((current) => !current)}
              aria-pressed={photosAuthorized}
              className="mb-6 flex w-full cursor-pointer items-start gap-3 rounded-[14px] bg-[#FBF1D6] px-4 py-[14px] text-left"
            >
              <span
                className={`mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                  photosAuthorized
                    ? "bg-[#5FB97E]"
                    : "border-[1.5px] border-[#E6D08A] bg-white"
                }`}
              >
                {photosAuthorized ? (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#fff"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : null}
              </span>
              <span className="text-[14px] leading-[1.45] text-[#8A7234]">
                Autorizo a la guardería a tomar y compartir fotos de mi hijo
                dentro de la app.
              </span>
            </button>

            {formError ? (
              <p className={`${errorClass} mb-[14px]`} role="alert">
                {formError}
              </p>
            ) : null}

            <button
              type="button"
              onClick={handleActivate}
              disabled={busy}
              className="block w-full rounded-[15px] bg-[linear-gradient(180deg,#F4977E,#EE8164)] py-[15px] text-center text-[16px] font-extrabold text-white shadow-[0_10px_22px_-8px_rgba(238,129,100,0.7)] disabled:opacity-60 cursor-pointer"
            >
              Activar mi cuenta
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={handleValidateCode}
            disabled={busy}
            className="block w-full rounded-[15px] bg-[linear-gradient(180deg,#F4977E,#EE8164)] py-[15px] text-center text-[16px] font-extrabold text-white shadow-[0_10px_22px_-8px_rgba(238,129,100,0.7)] disabled:opacity-60 cursor-pointer"
          >
            Validar código
          </button>
        )}

        <p className="mt-[22px] text-center text-[14.5px] text-[#94887B]">
          ¿Ya tenés cuenta?{" "}
          <Link href="/login" className="font-extrabold text-[#C5503A]">
            Iniciar sesión
          </Link>
        </p>
      </div>
    </div>
  );
}
