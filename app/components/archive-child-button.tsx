"use client";

import { useTransition } from "react";

import { archiveChild } from "@/app/actions/children";

// SPEC 10: logical delete from the profile (next to "Editar"). A native
// confirm guards the action — the child leaves the list for good (there is
// no unarchive UI yet). The action itself redirects back to /children.
export function ArchiveChildButton({ id, name }: { id: string; name: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!window.confirm(`¿Archivar a ${name}? Ya no va a aparecer en el listado.`)) {
          return;
        }
        startTransition(async () => {
          await archiveChild(id);
        });
      }}
      className="shrink-0 border-[1.5px] border-[#ECE0D0] bg-[#FFFDF9] text-[#6E6359] font-bold text-[14px] py-[9px] px-4 rounded-[12px] disabled:opacity-60"
    >
      Archivar
    </button>
  );
}
