// Las guías de /aprender, en orden.
export const GUIAS = [
  { slug: "que-es-vennett", clave: "g1", minutos: 2 },
  { slug: "crear-tu-estrategia", clave: "g2", minutos: 3 },
  { slug: "que-pasa-al-cierre", clave: "g3", minutos: 2 },
  { slug: "leer-la-clasificacion", clave: "g4", minutos: 2 },
] as const;

// Guías de consulta: fuera de la secuencia del primer mes y enlazadas desde /aprender, en este orden.
export const GUIAS_GENERALES = [
  { slug: "comparar-cartera-con-el-sp-500", clave: "g8", minutos: 4 },
  { slug: "que-es-el-paper-trading", clave: "g7", minutos: 3 },
  { slug: "leer-un-10-q", clave: "g6", minutos: 3 },
  { slug: "que-es-el-interes-compuesto", clave: "g9", minutos: 3 },
  { slug: "que-son-las-comisiones-de-un-fondo", clave: "g10", minutos: 3 },
  { slug: "rentabilidad-anualizada-que-es", clave: "g11", minutos: 3 },
  { slug: "que-es-la-regla-del-4", clave: "g12", minutos: 3 },
  { slug: "que-es-la-capitalizacion-bursatil", clave: "g13", minutos: 3 },
  { slug: "etf-o-fondo-de-inversion", clave: "g14", minutos: 3 },
  { slug: "que-es-la-diversificacion", clave: "g15", minutos: 3 },
  { slug: "que-es-el-per", clave: "g16", minutos: 3 },
  { slug: "per-trailing-y-forward", clave: "g17", minutos: 3 },
  { slug: "dividendos-o-recompras-de-acciones", clave: "g18", minutos: 3 },
  { slug: "que-es-el-drawdown", clave: "g19", minutos: 3 },
  { slug: "que-es-un-stop-loss", clave: "g20", minutos: 3 },
  { slug: "que-es-mcp", clave: "g21", minutos: 4 },
] as const;

// Secciones de las guías de texto corrido y la calculadora a la que enlazan, si la hay.
export const SECCIONES_GUIA: Partial<Record<Guia["clave"], number>> = {
  g7: 4, g8: 4, g9: 5, g10: 5, g11: 5, g12: 5, g13: 5, g14: 5, g15: 5, g16: 5, g17: 5, g18: 5, g19: 5, g20: 5, g21: 5,
};
export const CALCULADORA_GUIA: Partial<Record<Guia["clave"], string>> = {
  g8: "activos", g9: "interes-compuesto", g10: "comisiones-fondos", g11: "rentabilidad-anualizada", g12: "fire",
  g14: "comisiones-fondos",
};
// Guía hermana que se enlaza tras el cuerpo; su texto va en learn_<clave>_rel_d.
export const GUIA_RELACIONADA: Partial<Record<Guia["clave"], Guia["clave"]>> = { g16: "g17", g17: "g16" };

// Listas del screener que aplican a cada guía; los ids son los del catálogo de pantallas.
export const SCREENER_GUIA: Partial<Record<Guia["clave"], readonly string[]>> = {
  g2: ["roe"], g8: ["top500"], g13: ["pequenas", "medianas"], g16: ["per_bajo", "margen"], g17: ["per_bajo"],
};

export type Guia = (typeof GUIAS)[number] | (typeof GUIAS_GENERALES)[number];

export function guiasVisibles(): Guia[] {
  return [...GUIAS];
}

export function todasLasGuias(): Guia[] {
  return [...GUIAS, ...GUIAS_GENERALES];
}
