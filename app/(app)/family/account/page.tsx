import type { Metadata } from "next";

// Placeholder for the real family-account screen (references/pantallas/
// familia-cuenta.dc.html — deferred to its own spec).
export const metadata: Metadata = {
  title: "Mi cuenta · OpenDayCare",
};

export default function FamilyAccountPage() {
  return (
    <div className="mx-auto w-full max-w-[760px] pt-[34px] px-4 pb-20 lg:px-10">
      <div className="mb-6">
        <div className="mb-1 text-[12.5px] font-extrabold tracking-[0.8px] text-[#D9583C]">
          TU FAMILIA
        </div>
        <h1 className="m-0 font-display font-semibold text-[30px] text-[#3F362E]">
          Mi cuenta
        </h1>
        <p className="mt-[5px] mb-0 text-[14.5px] text-[#94887B]">
          Acá vas a poder revisar los datos de tu cuenta y de los chicos
          vinculados.
        </p>
      </div>
    </div>
  );
}
