"use client";

import type { CSSProperties } from "react";

const TRAZOS = {
  wallet: [
    "M4 7.5A2.5 2.5 0 0 1 6.5 5h10A2.5 2.5 0 0 1 19 7.5v8A2.5 2.5 0 0 1 16.5 18h-10A2.5 2.5 0 0 1 4 15.5z",
    "M4 10h16M16.5 14.5h.01",
  ],
  lista: ["M7 4.5h10a1 1 0 0 1 1 1V20l-6-4-6 4V5.5a1 1 0 0 1 1-1Z"],
  listaLineas: ["M8 6.5h12", "M8 12h12", "M8 17.5h12", "M4 6.5h.01", "M4 12h.01", "M4 17.5h.01"],
  importar: ["M12 4v10M8 10.5l4 4 4-4M4.5 19.5h15"],
  mas: ["M12 5v14M5 12h14"],
  atras: ["M19 12H5M11 6l-6 6 6 6"],
  chev: ["m9 6 6 6-6 6"],
  selector: ["m7 15 5 5 5-5M7 9l5-5 5 5"],
  borrar: ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
  lapiz: ["M4 20h4L19 9l-4-4L4 16v4Z", "m13.5 6.5 4 4"],
  check: ["m5 12.5 4.5 4.5L19 7.5"],
  carpeta: ["M3.5 8.5h17v10a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-10Z", "M8 8.5V6.5A1.5 1.5 0 0 1 9.5 5h5A1.5 1.5 0 0 1 16 6.5v2", "M3.5 13h17"],
} as const;

export type GlifoSeguimiento = keyof typeof TRAZOS;

export function IconoSeguimiento({
  glifo, tamano = 19, grosor = 1.9,
}: { glifo: GlifoSeguimiento; tamano?: number; grosor?: number }) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={grosor} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {TRAZOS[glifo].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** Baldosa de cartera (wallet) o lista (marcador), o de importar en las hojas. */
export function TileSeguimiento({
  tipo, tamano = 34,
}: { tipo: "wallet" | "lista" | "importar"; tamano?: number }) {
  const glifo: GlifoSeguimiento = tipo === "wallet" ? "carpeta" : tipo;
  return (
    <span
      className={`sg-tile${tipo === "lista" ? " lista" : ""}`}
      style={{ "--s": `${tamano}px` } as CSSProperties}
      aria-hidden="true"
    >
      <IconoSeguimiento glifo={glifo} tamano={Math.round(tamano * 0.56)} />
    </span>
  );
}

/** Tres puntos del menú de opciones. */
export function IconoMas({ tamano = 20 }: { tamano?: number }) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}
