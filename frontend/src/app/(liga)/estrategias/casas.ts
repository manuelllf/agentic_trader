import type { ClaveCasa } from "../_ui/casa";

// Las estrategias de la casa con página pública, en orden. Cada slug lleva las palabras que se buscan y no cambia.
export const ESTRATEGIAS_CASA = [
  { slug: "alpha-agente-ia", clave: "alpha", minutos: 3 },
  { slug: "omega-caidas-fuertes", clave: "omega", minutos: 4 },
  { slug: "lambda-puntuacion", clave: "lambda", minutos: 3 },
] as const satisfies readonly { slug: string; clave: ClaveCasa; minutos: number }[];

export type EstrategiaCasa = (typeof ESTRATEGIAS_CASA)[number];

export function estrategiaPorSlug(slug: string): EstrategiaCasa | undefined {
  return ESTRATEGIAS_CASA.find(e => e.slug === slug);
}

/** Las otras dos estrategias, para el «Lee también» de cada página. */
export function otrasEstrategias(slug: string): EstrategiaCasa[] {
  return ESTRATEGIAS_CASA.filter(e => e.slug !== slug);
}
