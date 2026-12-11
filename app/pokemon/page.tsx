import type { Metadata } from "next";
import Link from "next/link";

import { PokemonViewer } from "@/app/components/pokemon-viewer";

export const metadata: Metadata = {
  title: "Pokédex · OpenDayCare",
};

export default function PokemonPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <h1 className="font-display text-[34px] font-semibold text-[#3F362E]">
        ¿Cuál es el Pokémon actual?
      </h1>

      <PokemonViewer />

      <Link href="/" className="text-[14.5px] font-extrabold text-[#C5503A]">
        ← Volver al inicio
      </Link>
    </div>
  );
}
