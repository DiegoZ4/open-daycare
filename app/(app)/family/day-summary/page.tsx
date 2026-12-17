import type { Metadata } from "next";

// Placeholder for the real day-summary screen (references/pantallas/
// resumen-dia.dc.html — deferred to its own spec).
export const metadata: Metadata = {
  title: "Resumen del día · OpenDayCare",
};

export default function DaySummaryPage() {
  return (
    <div className="mx-auto w-full max-w-[760px] pt-[34px] px-4 pb-20 lg:px-10">
      <div className="mb-6">
        <div className="mb-1 text-[12.5px] font-extrabold tracking-[0.8px] text-[#D9583C]">
          TU FAMILIA
        </div>
        <h1 className="m-0 font-display font-semibold text-[30px] text-[#3F362E]">
          Resumen del día
        </h1>
        <p className="mt-[5px] mb-0 text-[14.5px] text-[#94887B]">
          Estamos preparando esta pantalla: vas a poder ver qué hizo cada hijo
          durante el día, todo junto.
        </p>
      </div>
    </div>
  );
}
