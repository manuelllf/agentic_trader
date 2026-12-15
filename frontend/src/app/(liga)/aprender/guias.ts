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
] as const;

// Secciones de las guías de texto corrido y la calculadora a la que enlazan, si la hay.
export const SECCIONES_GUIA: Partial<Record<Guia["clave"], number>> = { g7: 4, g8: 4, g9: 5, g10: 5, g11: 5, g12: 5 };
export const CALCULADORA_GUIA: Partial<Record<Guia["clave"], string>> = {
  g8: "activos", g9: "interes-compuesto", g10: "comisiones-fondos", g11: "rentabilidad-anualizada", g12: "fire",
};

export type Guia = (typeof GUIAS)[number] | (typeof GUIAS_GENERALES)[number];

export function guiasVisibles(): Guia[] {
  return [...GUIAS];
}

export function todasLasGuias(): Guia[] {
  return [...GUIAS, ...GUIAS_GENERALES];
}
