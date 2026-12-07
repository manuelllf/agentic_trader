import type { EscudoValor } from "@/compartido/ui/escudoDatos";

/** Lo que la liga enseña de cada miembro. El servidor manda los números como texto. */
export type EstrategiaMiembro = {
  id: string;
  nombre: string;
  visibilidad: string;
  escudo: EscudoValor;
};

export type Miembro = {
  alias: string;
  es_yo: boolean;
  unido: string;
  estrategia: EstrategiaMiembro | null;
  rentabilidad_mes: string | null;
  diferencia_mes: string | null;
  serie_semana: string[];
  serie_temporada: string[];
  puntos: number | null;
  movimiento: number | null;
  dif_sp: string | null;
  acumulado: { rentabilidad: string; diferencia_pp: string } | null;
};

export type Panel = "semana" | "tabla";
export type Modo = "vs" | "rent" | "pts";

export const MODOS: Record<Panel, readonly Modo[]> = { semana: ["vs", "rent"], tabla: ["vs", "rent", "pts"] };

/** Puede verse la estrategia: la propia siempre, las demás solo si su autor la publica. */
export function puedeVerse(m: Miembro): boolean {
  return !!m.estrategia && (m.es_yo || m.estrategia.visibilidad === "publicada");
}

/** Semana: quien ya tiene rentabilidad del mes, de mejor a peor. */
export function ordenSemana(miembros: Miembro[]): (Miembro & { estrategia: EstrategiaMiembro })[] {
  const con = miembros.filter((m): m is Miembro & { estrategia: EstrategiaMiembro } => !!m.estrategia && m.rentabilidad_mes !== null);
  return con.sort((a, b) => Number(b.rentabilidad_mes) - Number(a.rentabilidad_mes) || a.alias.localeCompare(b.alias));
}

/** Clasificación de la temporada: puntos, luego diferencia con el S&P y luego alias. */
export function ordenTabla(miembros: Miembro[]): (Miembro & { estrategia: EstrategiaMiembro })[] {
  const con = miembros.filter((m): m is Miembro & { estrategia: EstrategiaMiembro } => !!m.estrategia);
  return con.sort((a, b) =>
    (b.puntos ?? 0) - (a.puntos ?? 0) ||
    Number(b.dif_sp ?? 0) - Number(a.dif_sp ?? 0) ||
    a.alias.localeCompare(b.alias));
}

/** Miembros sin resultado todavía en el panel que se mira. */
export function sinResultado(miembros: Miembro[], panel: Panel): Miembro[] {
  return panel === "semana"
    ? miembros.filter((m) => m.rentabilidad_mes === null)
    : miembros.filter((m) => !m.estrategia);
}

/** El número que se enseña en cada fila según el modo: texto con signo, porcentaje o puntos. */
export function valorDe(m: Miembro, panel: Panel, modo: Modo): { numero: number | null; porcentaje: string | null; puntos: number | null } {
  if (modo === "pts") return { numero: null, porcentaje: null, puntos: m.puntos };
  if (panel === "semana") {
    return modo === "vs"
      ? { numero: m.diferencia_mes === null ? null : Number(m.diferencia_mes), porcentaje: null, puntos: null }
      : { numero: null, porcentaje: m.rentabilidad_mes, puntos: null };
  }
  return modo === "vs"
    ? { numero: m.acumulado ? Number(m.acumulado.diferencia_pp) : m.dif_sp === null ? null : Number(m.dif_sp), porcentaje: null, puntos: null }
    : { numero: null, porcentaje: m.acumulado?.rentabilidad ?? null, puntos: null };
}
