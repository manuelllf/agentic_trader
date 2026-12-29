import type { Catalogo, Escudo, ParametroRegla, ReglaCatalogo, ReglaElegida } from "@/lib/liga/api";
import type { EscudoValor } from "../_ui/Escudo";
import { tamanoDeListas, type ReglaConFrase } from "./frase";

export const PESO_PREGUNTA = "pregunta";
const BASE_N = [3, 5, 7, 10] as const;

export function pesosIniciales(catalogo: Catalogo): Record<string, number> {
  return Object.fromEntries(catalogo.pesos.claves.map((k) => [k, k === PESO_PREGUNTA ? 0 : 20]));
}

/** Porcentajes enteros que suman 100 repartiendo los restos por mayor fracción. */
export function porcentajes(claves: string[], pesos: Record<string, number>): number[] {
  const total = claves.reduce((suma, k) => suma + (pesos[k] ?? 0), 0);
  if (!total) return claves.map(() => 0);
  const exactos = claves.map((k) => ((pesos[k] ?? 0) * 100) / total);
  const enteros = exactos.map(Math.floor);
  const restos = exactos.map((v, i) => ({ i, resto: v - (enteros[i] ?? 0) })).sort((a, b) => b.resto - a.resto);
  const faltan = 100 - enteros.reduce((a, b) => a + b, 0);
  for (let i = 0; i < faltan; i++) {
    const destino = restos[i]?.i;
    if (destino !== undefined) enteros[destino] = (enteros[destino] ?? 0) + 1;
  }
  return enteros;
}

/** Opciones válidas de número de empresas; se acotan si las reglas que suman son listas cerradas. */
export function opcionesNEmpresas(
  base: readonly number[],
  reglas: readonly ReglaElegida[],
  catalogo: readonly ReglaConFrase[],
  actual: number,
): number[] {
  const fuente = base.length > 0 ? base : BASE_N;
  const tope = tamanoDeListas(reglas, catalogo);
  const candidatas = fuente.filter((n) => !tope || n < tope);
  const resultado = new Set<number>(candidatas);
  if (!tope || actual <= tope) resultado.add(actual);
  if (tope) resultado.add(tope);
  return [...resultado].sort((a, b) => a - b);
}

/** Ajusta n_empresas cuando las reglas que suman forman una lista cerrada. */
export function ajustarNEmpresas(
  actual: number,
  reglas: readonly ReglaElegida[],
  catalogo: readonly ReglaConFrase[],
): number {
  return tamanoDeListas(reglas, catalogo) ?? actual;
}

/** Parámetros por defecto al añadir una regla del catálogo ampliado. */
export function paramsPorDefecto(def: ReglaCatalogo): Record<string, unknown> {
  if (def.clave === "tamano" || def.forma === "tamano") {
    const desde = def.parametros.find((p) => p.nombre === "desde")?.defecto ?? 10000;
    const hasta = def.parametros.find((p) => p.nombre === "hasta")?.defecto ?? 5000000;
    return { desde, hasta };
  }
  if (def.forma === "lista") {
    return { empresas: (def.empresas ?? []).filter((e) => e.disponible !== false).map((e) => e.ticker) };
  }
  if (def.forma === "empresas") return { empresas: [] };
  const salida: Record<string, unknown> = {};
  for (const p of def.parametros) {
    if (p.tipo === "sectores") salida[p.nombre] = [];
    else if (p.tipo === "empresas") salida[p.nombre] = Array.isArray(p.defecto) ? [...p.defecto] : [];
    else if (p.defecto !== null && p.defecto !== undefined) salida[p.nombre] = p.defecto;
  }
  return salida;
}

/** Escudo en el formato exacto que pide la API (color2 relleno e iniciales null si vacías). */
export function escudoParaApi(cr: EscudoValor): Omit<Escudo, "color2"> & { color2: string } {
  const iniciales = cr.iniciales?.trim() ? cr.iniciales.trim().toUpperCase() : null;
  return { forma: cr.forma, dibujo: cr.dibujo, color1: cr.color1, color2: cr.color2 || cr.color1, iniciales };
}

export function extremos(p: ParametroRegla): { min: number; max: number } {
  return { min: Number(p.valores?.[0] ?? p.minimo ?? 0), max: Number(p.valores?.at(-1) ?? p.maximo ?? 100) };
}

export function posicionHistograma(valor: number, minimo: number, maximo: number, logaritmico = false): number {
  const transformar = (n: number) => (logaritmico ? Math.log(Math.max(n, minimo || 1)) : n);
  const amplitud = transformar(maximo) - transformar(minimo);
  if (!Number.isFinite(amplitud) || amplitud === 0) return 0;
  return Math.max(0, Math.min(1, (transformar(valor) - transformar(minimo)) / amplitud));
}

export type VistaPreviaEstudio = "cargando" | "error" | "datos";

/**
 * Qué enseñar de la previa. Con cuerpo del servidor solo hay cifra si el servidor contó de
 * verdad: «disponible»/«incompleto» traen `cumplen_reglas` y «sin_datos» lo trae nulo.
 */
export function vistaPreviaEstudio(entrada: {
  hayDatos: boolean;
  fallo: boolean;
  estado?: string | null;
  cumplen?: number | null;
  cumplenMercado?: number | null;
}): VistaPreviaEstudio {
  if (!entrada.hayDatos) {
    if (entrada.cumplenMercado != null) return "datos";
    return entrada.fallo ? "error" : "cargando";
  }
  if (entrada.estado === "sin_datos" || entrada.cumplen == null) {
    return entrada.cumplenMercado != null ? "datos" : "error";
  }
  return "datos";
}

/** La lista de «Hoy entran» solo afirma que está vacía cuando la previa trae datos reales. */
export function vistaListaHoy(
  previa: { estado?: string | null; cumplen_reglas?: number | null } | null,
  fallo: boolean,
): VistaPreviaEstudio {
  if (previa && previa.estado !== "sin_datos" && previa.cumplen_reglas != null) return "datos";
  if (!previa && !fallo) return "cargando";
  return "error";
}

const GRIS_NEUTRO = "#7B8688";

/** Color dominante del escudo para el halo ambiental y el degradado de la curva. */
export function tinteEscudo(escudo: Pick<EscudoValor, "color1" | "color2" | "dibujo">): string {
  const c1 = (escudo.color1 || "").toUpperCase();
  if (c1 === "#FFFFFF" || c1 === "#141414") {
    return escudo.dibujo === "liso" ? GRIS_NEUTRO : (escudo.color2 || GRIS_NEUTRO);
  }
  return escudo.color1 || GRIS_NEUTRO;
}
