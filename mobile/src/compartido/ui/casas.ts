/**
 * Escudos oficiales de las casas. Copia de frontend/src/app/(liga)/_ui/casa.ts: si cambia allí,
 * cambiar también aquí.
 */
export const CASA = {
  alpha: { color: "#0F6B57", tinta: "#E6F4EE", glifo: "α" },
  omega: { color: "#B5602A", tinta: "#FFF0E2", glifo: "Ω" },
  lambda: { color: "#4A5360", tinta: "#EDF0F3", glifo: "λ" },
} as const;

export type ClaveCasa = keyof typeof CASA;
