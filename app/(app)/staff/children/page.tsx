import type { Metadata } from "next";
import { Suspense } from "react";

import { ChildCard } from "@/app/components/child-card";
import { AddChildButton } from "@/app/components/add-child-button";
import { getDaycareChildren, getDaycareRooms } from "@/app/lib/children";

export const metadata: Metadata = {
  title: "Niños · OpenDayCare",
};

export default function ChildrenPage() {
  return (
    // Children depend on the session (cookies + DB read), so the content
    // streams at request time inside Suspense — the layout's AuthGuard
    // pattern (see specs/09 step 3 and specs/10 step 3).
    <Suspense fallback={null}>
      <ChildrenContent />
    </Suspense>
  );
}

async function ChildrenContent() {
  // Rooms feed the add-child modal's sala select (SPEC 10).
  const [children, rooms] = await Promise.all([
    getDaycareChildren(),
    getDaycareRooms(),
  ]);

  return (
    <div className="mx-auto w-full max-w-[880px] pt-[34px] px-4 pb-20 lg:px-10">
      <div className="flex items-end justify-between gap-4 mb-[22px]">
        <div>
          <div className="mb-1 text-[12.5px] font-extrabold tracking-[0.8px] text-[#D9583C]">
            GESTIÓN
          </div>
          <h1 className="m-0 font-display font-semibold text-[30px] text-[#3F362E]">Niños</h1>
        </div>
        <AddChildButton rooms={rooms} />
      </div>

      <div className="flex items-center gap-[11px] bg-[#FFFDF9] border border-[#ECE0D0] rounded-[14px] py-3 px-4 mb-[22px]">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#B0A290"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          type="text"
          placeholder="Buscar niño…"
          className="flex-1 border-none bg-transparent text-[15px] text-[#3F362E]"
        />
      </div>

      {children.length === 0 ? (
        // Empty state (SPEC 10): the DB starts with no children; the comp
        // has no design for this case, so this is the agreed minimal layout.
        <div className="flex flex-col items-center rounded-[18px] border-[1.5px] border-dashed border-[#E7DAC8] bg-[#FFFDF9] py-16 px-6 text-center">
          <p className="m-0 mb-[6px] font-display font-semibold text-[18px] text-[#3F362E]">
            Todavía no hay niños
          </p>
          <p className="m-0 text-[14px] text-[#94887B]">
            Usá el botón “Agregar niño” para dar de alta al primero.
          </p>
        </div>
      ) : (
        <>
          {/* Label stays as the comp's: the list does not filter by room
              (SPEC 04 decision); only the count is real now (SPEC 10). */}
          <div className="flex items-center gap-3 mb-[14px]">
            <span className="text-[12.5px] font-extrabold tracking-[0.8px] text-[#3F362E] uppercase">
              Sala Soles
            </span>
            <span className="text-[13px] text-[#A89A8B]">
              {children.length} niños
            </span>
            <span className="flex-1 h-px bg-[#E7DAC8]" />
          </div>

          <div className="grid grid-cols-1 gap-[14px] sm:grid-cols-2">
            {children.map((child) => (
              <ChildCard key={child.id} child={child} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
