// La página la lee en el servidor y la isla en el navegador, sin `@/lib/api` (evita arrastrar Supabase).
import { cache } from "react";
import type { components } from "@vennett/liga-contrato/liga";
import { localeTag, type Locale } from "@/i18n/locale";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const RUTA_BASE = "/liga/publico/activos";

export type MonedaActivos = components["schemas"]["ActivosOut"]["moneda"];
export type OperacionActivos = components["schemas"]["OperacionOut"];
export type TramoActivos = components["schemas"]["TramoOut"];
export type TasaActivos = components["schemas"]["TasaOut"];
export type CambioDivisaActivos = components["schemas"]["CambioDivisaOut"];
export type ResultadoActivos = components["schemas"]["ActivosOut"];
export type ItemCatalogoActivos = components["schemas"]["CatalogoItemOut"];
export type CatalogoActivos = components["schemas"]["CatalogoOut"];
export type EjemploActivos = components["schemas"]["EjemploOut"];

export type CodigoErrorActivos =
  | "entrada_invalida"
  | "ticker_fuera_del_catalogo"
  | "compra_no_anterior_a_venta"
  | "fecha_futura"
  | "fecha_anterior_a_los_datos"
  | "sin_datos"
  | "demasiadas_peticiones"
  | "calculadora_apagada"
  | "error_red";

const CODIGOS_CONOCIDOS = new Set<CodigoErrorActivos>([
  "entrada_invalida",
  "ticker_fuera_del_catalogo",
  "compra_no_anterior_a_venta",
  "fecha_futura",
  "fecha_anterior_a_los_datos",
  "sin_datos",
  "demasiadas_peticiones",
  "calculadora_apagada",
]);

export interface ErrorCalculoActivos {
  codigo: CodigoErrorActivos;
  ticker?: string;
  primer_dia?: string;
  campo?: string;
  campos?: string[];
  reintentarSegundos?: number;
}

export type RespuestaCalculoActivos =
  | { ok: true; datos: ResultadoActivos }
  | { ok: false; error: ErrorCalculoActivos };

export interface ConsultaActivosParams {
  ticker: string;
  compra: string;
  venta: string;
  importe: number;
  moneda: MonedaActivos;
}

export type TraductorActivos = (clave: string, valores?: Record<string, string | number>) => string;

/** En el servidor: si la API falla o está apagada, devuelve null para no inventar datos. */
export async function leerEjemploActivos(moneda: MonedaActivos = "EUR"): Promise<EjemploActivos | null> {
  try {
    const r = await fetch(`${API_URL}${RUTA_BASE}/ejemplo?moneda=${encodeURIComponent(moneda)}`, {
      next: { revalidate: 600 },
    });
    if (!r.ok) return null;
    return (await r.json()) as EjemploActivos;
  } catch {
    return null;
  }
}

/** En el servidor: true solo si hay ejemplo real disponible, deduplicado por petición con React.cache. */
export const activosDisponibles = cache(async (): Promise<boolean> => {
  const ejemplo = await leerEjemploActivos("EUR");
  return ejemplo?.estado === "ok" && Boolean(ejemplo.resultado);
});

/** En el servidor: catálogo de empresas elegibles con su primer día con datos. */
export async function leerCatalogoActivos(): Promise<CatalogoActivos | null> {
  try {
    const r = await fetch(`${API_URL}${RUTA_BASE}/catalogo`, {
      next: { revalidate: 600 },
    });
    if (!r.ok) return null;
    return (await r.json()) as CatalogoActivos;
  } catch {
    return null;
  }
}

function leerRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const segundos = Number.parseInt(header.trim(), 10);
  return Number.isFinite(segundos) && segundos > 0 ? segundos : undefined;
}

function extraerError(status: number, cuerpo: unknown, retryAfterHeader: string | null): ErrorCalculoActivos {
  const reintentarSegundos = leerRetryAfter(retryAfterHeader);
  if (status === 429) {
    return { codigo: "demasiadas_peticiones", reintentarSegundos };
  }
  if (status === 503) {
    return { codigo: "calculadora_apagada" };
  }
  const detail =
    cuerpo && typeof cuerpo === "object" && "detail" in cuerpo
      ? (cuerpo as { detail?: unknown }).detail
      : null;
  if (detail && typeof detail === "object" && "codigo" in detail) {
    const raw = detail as Record<string, unknown>;
    const codigoCrudo = typeof raw.codigo === "string" ? raw.codigo : "";
    if (CODIGOS_CONOCIDOS.has(codigoCrudo as CodigoErrorActivos)) {
      return {
        codigo: codigoCrudo as CodigoErrorActivos,
        ticker: typeof raw.ticker === "string" ? raw.ticker : undefined,
        primer_dia: typeof raw.primer_dia === "string" ? raw.primer_dia : undefined,
        campo: typeof raw.campo === "string" ? raw.campo : undefined,
        campos: Array.isArray(raw.campos) ? raw.campos.filter((c): c is string => typeof c === "string") : undefined,
        reintentarSegundos,
      };
    }
  }
  return { codigo: "error_red" };
}

/** En el navegador: llama directo al backend para que el límite por IP cuente la IP real. */
export async function calcularActivos(
  params: ConsultaActivosParams,
  signal?: AbortSignal,
): Promise<RespuestaCalculoActivos> {
  const query = new URLSearchParams({
    ticker: params.ticker,
    compra: params.compra,
    venta: params.venta,
    importe: String(params.importe),
    moneda: params.moneda,
  });
  try {
    const r = await fetch(`${API_URL}${RUTA_BASE}/calculo?${query.toString()}`, { signal });
    if (r.ok) {
      return { ok: true, datos: (await r.json()) as ResultadoActivos };
    }
    const cuerpo = await r.json().catch(() => null);
    return { ok: false, error: extraerError(r.status, cuerpo, r.headers.get("Retry-After")) };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { ok: false, error: { codigo: "error_red" } };
  }
}

export function formatearFechaLarga(iso: string, idioma: Locale): string {
  const fecha = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat(localeTag(idioma), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(fecha);
}

export function formatearDiaSemana(iso: string, idioma: Locale): string {
  const fecha = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime())) return "";
  return new Intl.DateTimeFormat(localeTag(idioma), {
    weekday: "long",
    timeZone: "UTC",
  }).format(fecha);
}

/** Traduce un código de error del backend al texto localizado, sin usar textos del servidor. */
export function mensajeErrorActivos(
  error: ErrorCalculoActivos,
  idioma: Locale,
  t: TraductorActivos,
  nombrePorTicker?: (ticker: string) => string,
): string {
  switch (error.codigo) {
    case "entrada_invalida":
      return t("activos_err_entrada_invalida");
    case "ticker_fuera_del_catalogo":
      return t("activos_err_ticker_fuera");
    case "compra_no_anterior_a_venta":
      return t("activos_err_compra_venta");
    case "fecha_futura":
      return t("activos_err_fecha_futura");
    case "fecha_anterior_a_los_datos": {
      if (error.primer_dia && error.ticker) {
        const activo = nombrePorTicker ? nombrePorTicker(error.ticker) : error.ticker;
        return t("activos_err_fecha_anterior_empresa", {
          activo,
          fecha: formatearFechaLarga(error.primer_dia, idioma),
        });
      }
      return t("activos_err_fecha_anterior");
    }
    case "sin_datos":
      return t("activos_err_sin_datos");
    case "demasiadas_peticiones":
      return error.reintentarSegundos
        ? t("activos_err_demasiadas_con_espera", { segundos: error.reintentarSegundos })
        : t("activos_err_demasiadas");
    case "calculadora_apagada":
      return t("activos_err_apagada");
    case "error_red":
    default:
      return t("activos_err_red");
  }
}
