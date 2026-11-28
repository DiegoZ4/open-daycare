"use client";

import { useCallback, useState } from "react";
import { AddChildModal } from "@/app/components/add-child-modal";
import type { Child } from "@/app/data/children";
import type { Room } from "@/app/lib/children";

// The profile page is a server component; this wrapper owns the modal's
// open state and renders it in edit mode with the child's data preloaded.
// Rooms come from the DB via the page (SPEC 10).
export function EditChildButton({ child, rooms }: { child: Child; rooms: Room[] }) {
  const [open, setOpen] = useState(false);

  const handleClose = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="shrink-0 border-[1.5px] border-[#ECE0D0] bg-[#FFFDF9] text-[#6E6359] font-bold text-[14px] py-[9px] px-4 rounded-[12px]"
      >
        Editar
      </button>

      {open ? (
        <AddChildModal mode="edit" child={child} rooms={rooms} onClose={handleClose} />
      ) : null}
    </>
  );
}
