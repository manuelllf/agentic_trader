import type { ReactNode } from "react";
import type { FamiliaPantalla } from "../catalogo";

const TRAZOS: Record<FamiliaPantalla, ReactNode> = {
  sector: (
    <>
      <path d="M12 3l9 4.5-9 4.5-9-4.5L12 3z" />
      <path d="M3 12l9 4.5 9-4.5" />
      <path d="M3 16.5L12 21l9-4.5" />
    </>
  ),
  combinada: (
    <>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
  ranking: (
    <>
      <path d="M3 20h18" />
      <path d="M6 20v-6M12 20V9M18 20V4" />
    </>
  ),
};

export function IconoFamilia({ familia }: { familia: FamiliaPantalla }) {
  return (
    <span className="tile" aria-hidden="true">
      <span className="icono">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round">
          {TRAZOS[familia]}
        </svg>
      </span>
    </span>
  );
}
