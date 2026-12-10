// Las guías de /aprender, en orden.
export const GUIAS = [
  { slug: "que-es-la-liga", clave: "g1", minutos: 2 },
  { slug: "crear-tu-estrategia", clave: "g2", minutos: 3 },
  { slug: "que-pasa-al-cierre", clave: "g3", minutos: 2 },
  { slug: "leer-la-clasificacion", clave: "g4", minutos: 2 },
] as const;

// Guías de consulta: fuera de la secuencia del primer mes y enlazadas desde /aprender, en este orden.
export const GUIAS_GENERALES = [
  { slug: "comparar-cartera-con-el-sp-500", clave: "g8", minutos: 4 },
  { slug: "que-es-el-paper-trading", clave: "g7", minutos: 3 },
  { slug: "leer-un-10-q", clave: "g6", minutos: 3 },
] as const;

export type Guia = (typeof GUIAS)[number] | (typeof GUIAS_GENERALES)[number];

export function guiasVisibles(): Guia[] {
  return [...GUIAS];
}

export function todasLasGuias(): Guia[] {
  return [...GUIAS, ...GUIAS_GENERALES];
}
