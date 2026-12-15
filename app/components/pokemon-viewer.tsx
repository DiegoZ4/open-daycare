"use client";

import { useEffect, useState } from "react";

const POKEAPI_BASE_URL = "https://pokeapi.co/api/v2/pokemon";
const FIRST_POKEMON_ID = 1;
const LAST_POKEMON_ID = 1025;

type PokemonSprites = {
  front_default: string | null;
  other: { "official-artwork": { front_default: string | null } };
};

type Pokemon = {
  id: number;
  name: string;
  height: number;
  weight: number;
  sprites: PokemonSprites;
  types: { type: { name: string } }[];
};

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

const navButtonClass =
  "rounded-[14px] border-[1.5px] border-[#EADFD0] bg-white px-5 py-3 text-[15px] font-extrabold text-[#3F362E] shadow-[0_6px_14px_-8px_rgba(63,54,46,0.4)] transition hover:bg-[#FBF4EC] disabled:cursor-not-allowed disabled:opacity-50";

export function PokemonViewer() {
  const [currentId, setCurrentId] = useState(FIRST_POKEMON_ID);
  const [pokemon, setPokemon] = useState<Pokemon | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCurrentPokemon() {
      try {
        const response = await fetch(`${POKEAPI_BASE_URL}/${currentId}`, {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`PokéAPI responded with ${response.status}`);
        }
        setPokemon((await response.json()) as Pokemon);
        setLoading(false);
      } catch (requestError) {
        // Ignore aborts triggered by navigating to another Pokémon.
        if (requestError instanceof DOMException && requestError.name === "AbortError") {
          return;
        }
        setError("No se pudo cargar el Pokémon. Intentá de nuevo.");
        setLoading(false);
      }
    }

    loadCurrentPokemon();

    return () => controller.abort();
  }, [currentId]);

  // Loading/error are reset here (event handler, not effect) so the effect
  // body only talks to the external system (the fetch), per react-hooks rules.
  const goToId = (nextId: number) => {
    setLoading(true);
    setError(null);
    setCurrentId(nextId);
  };

  const goPrevious = () =>
    goToId(Math.max(FIRST_POKEMON_ID, currentId - 1));
  const goNext = () => goToId(Math.min(LAST_POKEMON_ID, currentId + 1));

  return (
    <div className="w-full max-w-[420px] rounded-[24px] border-[1.5px] border-[#EADFD0] bg-white p-8 text-center shadow-[0_10px_22px_-8px_rgba(63,54,46,0.2)]">
      {loading && <p className="py-24 text-[15px] text-[#94887B]">Cargando…</p>}

      {!loading && error && (
        <p className="py-24 text-[15px] font-bold text-[#C5503A]">{error}</p>
      )}

      {!loading && !error && pokemon && (
        <>
          <p className="mb-1 text-[13px] font-bold tracking-[0.7px] text-[#94887B]">
            N.º {String(pokemon.id).padStart(3, "0")}
          </p>

          {/* Plain <img>: sprites come from a third-party host and this demo
              avoids touching next.config.ts remotePatterns. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={
              pokemon.sprites.other["official-artwork"].front_default ??
              pokemon.sprites.front_default ??
              ""
            }
            alt={pokemon.name}
            width={160}
            height={160}
            className="mx-auto h-[160px] w-[160px] object-contain"
          />

          <h2 className="mb-3 font-display text-[30px] font-semibold text-[#3F362E]">
            {capitalize(pokemon.name)}
          </h2>

          <div className="mb-4 flex justify-center gap-2">
            {pokemon.types.map(({ type }) => (
              <span
                key={type.name}
                className="rounded-full bg-[#F6ECDF] px-3 py-1 text-[13px] font-bold text-[#3F362E]"
              >
                {capitalize(type.name)}
              </span>
            ))}
          </div>

          <p className="mb-6 text-[14px] text-[#94887B]">
            Altura: {(pokemon.height / 10).toFixed(1)} m · Peso:{" "}
            {(pokemon.weight / 10).toFixed(1)} kg
          </p>
        </>
      )}

      <div className="flex justify-center gap-3">
        <button
          type="button"
          onClick={goPrevious}
          disabled={loading || currentId <= FIRST_POKEMON_ID}
          className={navButtonClass}
        >
          ← Anterior
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={loading || currentId >= LAST_POKEMON_ID}
          className={navButtonClass}
        >
          Siguiente →
        </button>
      </div>
    </div>
  );
}
