import type { MiembroLiga } from "@/lib/liga/api";

export type MiembroConEstrategia = MiembroLiga & { estrategia: NonNullable<MiembroLiga["estrategia"]> };
export type PanelPrivada = "semana" | "tabla";
export type MotivoSinResultado = "no_estaba" | "esperando_cierre" | "sin_estrategia";
export type PendienteJornada = { miembro: MiembroLiga; motivo: MotivoSinResultado };

export type ResumenPuesto =
  | {
      participa: true;
      puesto: number;
      total: number;
      esLider: boolean;
      margen: number | null;
      rival: string | null;
    }
  | {
      participa: false;
      tieneEstrategia: boolean;
    };

/** Puede verse la estrategia: la propia siempre, las demás solo si su autor la publica. */
export function puedeVerse(m: MiembroLiga): boolean {
  return !!m.estrategia && (m.es_yo || m.estrategia.visibilidad === "publicada");
}

/** Resultado de un miembro en la jornada indicada: en curso usa *_mes, cerrada usa por_jornada. */
export function resultadoEnJornada(
  m: MiembroLiga,
  jornada: number | null,
  esActual: boolean,
): { rentabilidad: number; diferencia: number | null } | null {
  if (esActual || jornada === null) {
    if (m.rentabilidad_mes === null || m.rentabilidad_mes === undefined) return null;
    return {
      rentabilidad: Number(m.rentabilidad_mes),
      diferencia: m.diferencia_mes == null ? null : Number(m.diferencia_mes),
    };
  }
  const encontrada = (m.por_jornada ?? []).find((j) => j.numero === jornada);
  if (!encontrada) return null;
  return {
    rentabilidad: Number(encontrada.rentabilidad),
    diferencia: encontrada.diferencia == null ? null : Number(encontrada.diferencia),
  };
}

/** Ordena una jornada (en curso o cerrada) por rentabilidad de mayor a menor y desempata por alias. */
export function ordenJornada(
  miembros: readonly MiembroLiga[],
  jornada: number | null,
  esActual: boolean,
): MiembroConEstrategia[] {
  const con = miembros.filter(
    (m): m is MiembroConEstrategia => !!m.estrategia && resultadoEnJornada(m, jornada, esActual) !== null,
  );
  return con.sort((a, b) => {
    const ra = resultadoEnJornada(a, jornada, esActual)?.rentabilidad ?? 0;
    const rb = resultadoEnJornada(b, jornada, esActual)?.rentabilidad ?? 0;
    return rb - ra || a.alias.localeCompare(b.alias);
  });
}

/** Clasificación de la temporada: rentabilidad acumulada, luego diferencia con el S&P y alias. */
export function ordenTabla(miembros: readonly MiembroLiga[]): MiembroConEstrategia[] {
  // Sin acumulado todavía no hay fila en la tabla: su sitio es «Sin resultado».
  const con = miembros.filter((m): m is MiembroConEstrategia => !!m.estrategia && m.acumulado != null);
  return con.sort((a, b) => {
    const ra = Number(a.acumulado?.rentabilidad ?? 0);
    const rb = Number(b.acumulado?.rentabilidad ?? 0);
    if (rb !== ra) return rb - ra;
    return Number(b.dif_sp ?? 0) - Number(a.dif_sp ?? 0) || a.alias.localeCompare(b.alias);
  });
}

/** Miembros sin resultado en la jornada o temporada, con motivo para el subtítulo. */
export function sinResultadoJornada(
  miembros: readonly MiembroLiga[],
  panel: PanelPrivada,
  jornada: number | null,
  esActual: boolean,
): PendienteJornada[] {
  if (panel === "tabla") {
    const sinTabla: PendienteJornada[] = [];
    for (const miembro of miembros) {
      if (!miembro.estrategia) sinTabla.push({ miembro, motivo: "sin_estrategia" });
      else if (miembro.acumulado == null) sinTabla.push({ miembro, motivo: "esperando_cierre" });
    }
    return sinTabla;
  }
  const sinDato: PendienteJornada[] = [];
  const sinEst: PendienteJornada[] = [];
  for (const miembro of miembros) {
    if (!miembro.estrategia) {
      sinEst.push({ miembro, motivo: "sin_estrategia" });
    } else if (resultadoEnJornada(miembro, jornada, esActual) === null) {
      // Sin cerradas todavía, espera su primer cierre; si ya compitió, esta jornada no estaba.
      const nueva = esActual && (miembro.por_jornada?.length ?? 0) === 0;
      sinDato.push({ miembro, motivo: nueva ? "esperando_cierre" : "no_estaba" });
    }
  }
  return [...sinDato, ...sinEst];
}

/** Puesto grande y margen frente al líder o al segundo para la cabecera de una liga. */
export function resumenPuesto(
  filas: readonly MiembroConEstrategia[],
  miembros: readonly MiembroLiga[],
  panel: PanelPrivada,
  jornada: number | null,
  esActual: boolean,
): ResumenPuesto {
  const idx = filas.findIndex((f) => f.es_yo);
  if (idx < 0) {
    const yo = miembros.find((m) => m.es_yo);
    return { participa: false, tieneEstrategia: Boolean(yo?.estrategia) };
  }
  const esLider = idx === 0;
  if (filas.length < 2) {
    return { participa: true, puesto: idx + 1, total: filas.length, esLider, margen: null, rival: null };
  }
  const yo = filas[idx];
  const rivalFila = esLider ? filas[1] : filas[0];
  if (panel === "tabla") {
    const ra = yo.acumulado ? Number(yo.acumulado.rentabilidad) : null;
    const rb = rivalFila.acumulado ? Number(rivalFila.acumulado.rentabilidad) : null;
    if (ra === null || rb === null) {
      return { participa: true, puesto: idx + 1, total: filas.length, esLider, margen: null, rival: null };
    }
    return {
      participa: true,
      puesto: idx + 1,
      total: filas.length,
      esLider,
      margen: Math.abs(ra - rb),
      rival: rivalFila.estrategia.nombre || rivalFila.alias,
    };
  }
  const rentYo = resultadoEnJornada(yo, jornada, esActual)?.rentabilidad ?? 0;
  const rentRival = resultadoEnJornada(rivalFila, jornada, esActual)?.rentabilidad ?? 0;
  const margen = Math.abs(esLider ? rentYo - rentRival : rentRival - rentYo);
  return {
    participa: true,
    puesto: idx + 1,
    total: filas.length,
    esLider,
    margen,
    rival: rivalFila.estrategia.nombre || rivalFila.alias,
  };
}
