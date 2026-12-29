import { tamanoDeListas, type ReglaConFrase } from "@/compartido/estrategia/frase";
import type { EscudoValor } from "@/compartido/ui/escudoDatos";
import type { ReglaCatalogo, ReglaElegida } from "./tipos";

const BASE_N = [3, 5, 7, 10] as const;

/** Opciones de número de empresas: si las reglas que suman son listas cerradas, se ajusta al tamaño de la lista. */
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

/** Al cambiar reglas, ajusta n_empresas si las reglas que suman son listas cerradas. */
export function ajustarNEmpresas(
  actual: number,
  reglas: readonly ReglaElegida[],
  catalogo: readonly ReglaConFrase[],
): number {
  const tope = tamanoDeListas(reglas, catalogo);
  return tope ?? actual;
}

export type AccionCerrarEstudio = "descartar" | "guardar_lista" | "dejar_borrador";

/** Decide qué ocurre al cerrar el estudio: con reglas nuevas se guarda como Lista; sin ellas queda el borrador. */
export function accionAlCerrarEstudio(entrada: { editando: boolean; numReglas: number }): AccionCerrarEstudio {
  if (entrada.editando) return "descartar";
  return entrada.numReglas > 0 ? "guardar_lista" : "dejar_borrador";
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

/** Color de tinte ambiental para el halo a partir del escudo. */
export function tinteEscudo(escudo: EscudoValor): string {
  if (escudo.color1 === "#FFFFFF" || escudo.color1 === "#141414") {
    return escudo.dibujo === "liso" ? "#7B8688" : (escudo.color2 || "#7B8688");
  }
  return escudo.color1;
}

/** Parámetros iniciales al añadir una regla del catálogo (clásico o ampliado). */
export function paramsPorDefecto(def: ReglaCatalogo): Record<string, unknown> {
  if (def.clave === "tamano" || def.forma === "tamano") {
    const desde = def.parametros.find((p) => p.nombre === "desde")?.defecto ?? 10000;
    const hasta = def.parametros.find((p) => p.nombre === "hasta")?.defecto ?? 5000000;
    return { desde, hasta };
  }
  if (def.forma === "lista") {
    return { empresas: (def.empresas ?? []).filter((e) => e.disponible !== false).map((e) => e.ticker) };
  }
  if (def.forma === "empresas") {
    return { empresas: [] };
  }
  const salida: Record<string, unknown> = {};
  for (const p of def.parametros) {
    if (p.tipo === "sectores") salida[p.nombre] = [];
    else if (p.tipo === "empresas") salida[p.nombre] = Array.isArray(p.defecto) ? [...p.defecto] : [];
    else if (p.defecto !== null && p.defecto !== undefined) salida[p.nombre] = p.defecto;
  }
  return salida;
}
