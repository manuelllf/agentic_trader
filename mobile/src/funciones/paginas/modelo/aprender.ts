/** Las guías de Aprender, en orden. El premio no se enseña en la app: sus guías tampoco. */
export const GUIAS = [
  { slug: "que-es-la-liga", clave: "g1", minutos: 2 },
  { slug: "crear-tu-estrategia", clave: "g2", minutos: 3 },
  { slug: "que-pasa-al-cierre", clave: "g3", minutos: 2 },
  { slug: "leer-la-clasificacion", clave: "g4", minutos: 2 },
] as const;

export type Guia = (typeof GUIAS)[number];

/** Lo que el servidor manda sobre la jornada en juego (GET /liga/aprender/ciclo). */
export type CicloAprender = {
  jornada: { numero: number | null; dia_base: string; dia_inicio: string; dia_fin: string };
  escaneo: string | null;
  cierre_jornada: string;
  corte: string;
  cierre_cambios: string;
  apertura: string;
  puntos: { banda: string; gana: number; empata: number; pierde: number };
};

/** Cifras de la última foto del mercado (GET /liga/aprender/mercado). */
export type MercadoAprender = {
  foto_id: number;
  total: number;
  roe: { minimo: number; maximo: number; paso: number; defecto: number; pasan: number[] };
};

/** Cuántas empresas pasan la regla del ROE con ese umbral; null si el umbral no está en la tabla. */
export function pasanConRoe(m: MercadoAprender, umbral: number): number | null {
  const i = (umbral - m.roe.minimo) / m.roe.paso;
  return Number.isInteger(i) && i >= 0 && i < m.roe.pasan.length ? (m.roe.pasan[i] ?? null) : null;
}
