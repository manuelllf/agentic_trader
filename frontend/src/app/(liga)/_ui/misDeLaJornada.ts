import type { Escudo, JornadaDetalle, Portada } from "@/lib/liga/api";
import type { ClaveCasa } from "./casa";

export interface FilaJornadaMia {
  id: string | null;
  nombre: string;
  escudo: Escudo;
  casa: ClaveCasa | null;
  dif: number | null;
}

export interface MisDeLaJornada {
  numero: number;
  filas: FilaJornadaMia[];
  total: number;
}

/** Tus estrategias en la jornada en juego, en el orden de la clasificación.
 *  Misma regla que «Esta semana»: con cifra, sin las de la casa y con tu alias por autor. */
export function misDeLaJornada(
  portada: Portada | string | null | undefined,
  jornada: JornadaDetalle | string | null | undefined,
  alias: string | null | undefined,
): MisDeLaJornada | null {
  if (!portada || typeof portada === "string" || !alias) return null;
  const enJuego = portada.en_juego;
  if (!enJuego || !jornada || typeof jornada === "string" || !Array.isArray(jornada.filas)) return null;
  const filas = jornada.filas
    .filter((f) => f.rentabilidad !== null && f.rentabilidad !== undefined
      && !!f.equipo?.id && !f.equipo?.casa && f.equipo?.autor === alias)
    .map((f) => ({
      id: f.equipo.id,
      nombre: f.equipo.nombre,
      escudo: f.equipo.escudo,
      casa: f.equipo.casa,
      dif: f.dif_sp == null ? null : Number(f.dif_sp),
    }));
  if (filas.length === 0) return null;
  return { numero: enJuego.numero, filas, total: filas.length };
}
