// Las guías de /aprender, en orden.
export const GUIAS = [
  { slug: "que-es-la-liga", clave: "g1", minutos: 2 },
  { slug: "crear-tu-estrategia", clave: "g2", minutos: 3 },
  { slug: "que-pasa-al-cierre", clave: "g3", minutos: 2 },
  { slug: "leer-la-clasificacion", clave: "g4", minutos: 2 },
] as const;

export type Guia = (typeof GUIAS)[number];

export function guiasVisibles(): Guia[] {
  return [...GUIAS];
}
