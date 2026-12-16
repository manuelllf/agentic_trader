import type { EscudoValor } from "@/compartido/ui/escudoDatos";

/** Lo que la liga enseña de cada miembro. El servidor manda los números como texto. */
export type EstrategiaMiembro = {
  id: string;
  nombre: string;
  visibilidad: string;
  escudo: EscudoValor;
};

export type ResultadoJornada = {
  numero: number;
  rentabilidad: string;
  diferencia: string | null;
  puntos: number;
};

export type JornadaLiga = {
  numero: number;
  estado: string;
  sp_rentabilidad: string | null;
  dia_inicio: string;
  dia_fin: string;
};

export type Miembro = {
  alias: string;
  es_yo: boolean;
  unido: string;
  estrategia: EstrategiaMiembro | null;
  estrategia_fija?: boolean;
  rentabilidad_mes: string | null;
  diferencia_mes: string | null;
  serie_semana: string[];
  serie_temporada: string[];
  por_jornada?: ResultadoJornada[];
  puntos: number | null;
  movimiento: number | null;
  dif_sp: string | null;
  acumulado: { rentabilidad: string; diferencia_pp: string } | null;
};

export type MiembroConEstrategia = Miembro & { estrategia: EstrategiaMiembro };
export type Panel = "semana" | "tabla";
export type Modo = "vs" | "rent" | "pts";
export type MotivoSinResultado = "no_estaba" | "esperando_cierre" | "sin_estrategia";
export type PendienteJornada = { miembro: Miembro; motivo: MotivoSinResultado };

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

export type EstrategiaElegible = {
  id: string;
  nombre: string;
  estado: string;
};

export const MODOS: Record<Panel, readonly Modo[]> = { semana: ["rent", "vs"], tabla: ["rent", "vs"] };

/** Puede verse la estrategia: la propia siempre, las demás solo si su autor la publica. */
export function puedeVerse(m: Miembro): boolean {
  return !!m.estrategia && (m.es_yo || m.estrategia.visibilidad === "publicada");
}

/** Resultado de un miembro en la jornada indicada (en curso usa `*_mes`; cerrada usa `por_jornada`). */
export function resultadoEnJornada(
  m: Miembro,
  jornada: number | null,
  esActual: boolean,
): { rentabilidad: string; diferencia: string | null; puntos: number | null } | null {
  if (esActual || jornada === null) {
    if (m.rentabilidad_mes === null) return null;
    return { rentabilidad: m.rentabilidad_mes, diferencia: m.diferencia_mes, puntos: null };
  }
  const encontrada = (m.por_jornada ?? []).find((j) => j.numero === jornada);
  if (!encontrada) return null;
  return {
    rentabilidad: encontrada.rentabilidad,
    diferencia: encontrada.diferencia,
    puntos: encontrada.puntos,
  };
}

/** Ordena una jornada (en curso o cerrada) por rentabilidad de mayor a menor y desempata por alias. */
export function ordenJornada(
  miembros: readonly Miembro[],
  jornada: number | null,
  esActual: boolean,
): MiembroConEstrategia[] {
  const con = miembros.filter(
    (m): m is MiembroConEstrategia => !!m.estrategia && resultadoEnJornada(m, jornada, esActual) !== null,
  );
  return con.sort((a, b) => {
    const ra = Number(resultadoEnJornada(a, jornada, esActual)?.rentabilidad ?? 0);
    const rb = Number(resultadoEnJornada(b, jornada, esActual)?.rentabilidad ?? 0);
    return rb - ra || a.alias.localeCompare(b.alias);
  });
}

/** Semana en curso: quien ya tiene rentabilidad del mes, de mejor a peor. */
export function ordenSemana(miembros: Miembro[]): MiembroConEstrategia[] {
  return ordenJornada(miembros, null, true);
}

/** Clasificación de la temporada: rentabilidad acumulada, luego diferencia con el S&P y alias. */
export function ordenTabla(miembros: readonly Miembro[]): MiembroConEstrategia[] {
  const con = miembros.filter((m): m is MiembroConEstrategia => !!m.estrategia);
  return con.sort((a, b) => {
    const ra = a.acumulado ? Number(a.acumulado.rentabilidad) : null;
    const rb = b.acumulado ? Number(b.acumulado.rentabilidad) : null;
    if (ra !== null && rb !== null && rb !== ra) return rb - ra;
    if (ra === null && rb !== null) return 1;
    if (ra !== null && rb === null) return -1;
    return Number(b.dif_sp ?? 0) - Number(a.dif_sp ?? 0) || a.alias.localeCompare(b.alias);
  });
}

/** Miembros sin resultado todavía en el panel actual (compatibilidad con pruebas previas). */
export function sinResultado(miembros: Miembro[], panel: Panel): Miembro[] {
  return panel === "semana"
    ? miembros.filter((m) => m.rentabilidad_mes === null)
    : miembros.filter((m) => !m.estrategia);
}

/** Miembros sin resultado en la jornada o temporada, con motivo para el subtítulo. */
export function sinResultadoJornada(
  miembros: readonly Miembro[],
  panel: Panel,
  jornada: number | null,
  esActual: boolean,
): PendienteJornada[] {
  if (panel === "tabla") {
    return miembros.filter((m) => !m.estrategia).map((miembro) => ({ miembro, motivo: "sin_estrategia" }));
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

/** Dato de cada fila en jornada en curso o cerrada, más el valor con signo para el tono de la pastilla. */
export function valorEnJornada(
  m: Miembro,
  panel: Panel,
  modo: Modo,
  jornada: number | null,
  esActual: boolean,
): { numero: number | null; porcentaje: string | null; puntos: number | null; signoValor: number | null } {
  if (modo === "pts") return { numero: null, porcentaje: null, puntos: m.puntos, signoValor: null };
  if (panel === "semana") {
    const r = resultadoEnJornada(m, jornada, esActual);
    if (modo === "vs") {
      const n = r?.diferencia == null ? null : Number(r.diferencia);
      return { numero: n, porcentaje: null, puntos: null, signoValor: n };
    }
    const p = r?.rentabilidad ?? null;
    return { numero: null, porcentaje: p, puntos: null, signoValor: p == null ? null : Number(p) };
  }
  if (modo === "vs") {
    const n = m.acumulado ? Number(m.acumulado.diferencia_pp) : m.dif_sp === null ? null : Number(m.dif_sp);
    return { numero: n, porcentaje: null, puntos: null, signoValor: n };
  }
  const p = m.acumulado?.rentabilidad ?? null;
  return { numero: null, porcentaje: p, puntos: null, signoValor: p == null ? null : Number(p) };
}

/** El número que se enseña en cada fila según el modo en la jornada actual. */
export function valorDe(
  m: Miembro,
  panel: Panel,
  modo: Modo,
): { numero: number | null; porcentaje: string | null; puntos: number | null } {
  const { numero, porcentaje, puntos } = valorEnJornada(m, panel, modo, null, true);
  return { numero, porcentaje, puntos };
}

/** Puesto grande y margen frente al líder o al segundo para la cabecera de una liga. */
export function resumenPuesto(
  filas: readonly MiembroConEstrategia[],
  miembros: readonly Miembro[],
  panel: Panel,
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
  const yo = filas[idx]!;
  const rivalFila = esLider ? filas[1]! : filas[0]!;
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
      rival: rivalFila.alias,
    };
  }
  const rentYo = Number(resultadoEnJornada(yo, jornada, esActual)?.rentabilidad ?? 0);
  const rentRival = Number(resultadoEnJornada(rivalFila, jornada, esActual)?.rentabilidad ?? 0);
  const margen = Math.abs(esLider ? rentYo - rentRival : rentRival - rentYo);
  return {
    participa: true,
    puesto: idx + 1,
    total: filas.length,
    esLider,
    margen,
    rival: rivalFila.alias,
  };
}

/** Filtra las estrategias de la cuenta que pueden entrar en una liga: apuntadas o en curso. */
export function estrategiasApuntadas<T extends EstrategiaElegible>(lista: readonly T[]): T[] {
  return lista
    .filter((e) => e.estado === "jugando" || e.estado === "apuntada")
    .sort((a, b) => (a.estado === "jugando" ? 0 : 1) - (b.estado === "jugando" ? 0 : 1));
}
