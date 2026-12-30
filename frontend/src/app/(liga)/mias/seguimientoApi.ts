import type { components } from "@vennett/liga-contrato/liga";
import { llamar } from "@/lib/liga/api";
import { fetchPrivado } from "@/lib/liga/avisoAal2";
import { browserLocale } from "@/i18n/locale";
import { browserText } from "@/i18n/browser";
import { sesionCaducada, tokenSesion } from "@/lib/liga/supabase";
import { PERIODOS, type Periodo } from "@/lib/liga/grafica";
import { precargar } from "@/lib/liga/cache";

// Cliente de Seguimiento propio: carteras, listas, compras e importación de operaciones.
import { API_URL } from "@/lib/apiOrigen";

export type SeguimientoResumen = components["schemas"]["app__liga__rutas_seguimiento__SeguimientoOut"];
export type CarteraResumen = components["schemas"]["CarteraResumenOut"] & { dia_usd?: string | null };
export type ListaResumen = components["schemas"]["ListaResumenOut"];
export type Posicion = components["schemas"]["PosicionSeguimientoOut"] & { dia_usd?: string | null };
export type CarteraDetalle = Omit<components["schemas"]["CarteraDetalleOut"], "posiciones"> & {
  dia_usd?: string | null;
  posiciones: Posicion[];
};
export type Compra = components["schemas"]["CompraOut"];
export type SerieCartera = components["schemas"]["SerieOut"] & { t?: string[]; ganancia?: string | null };
export type ImportarResultado = components["schemas"]["ImportarOut"];
export type RechazoImportacion = components["schemas"]["RechazoOut"];
export type PeriodoSerie = Periodo;
export const PERIODOS_SERIE: readonly PeriodoSerie[] = PERIODOS;
export type TipoMovimiento = "compra" | "venta" | "dividendo";
export type Coincidencias = components["schemas"]["CoincidenciasOut"];
export type CoincidenciaFila = components["schemas"]["CoincidenciaFilaOut"];

export type FilaImportacionOk = {
  fila: number;
  ticker: string;
  tipo?: TipoMovimiento;
  acciones: string;
  precio: string;
  importe?: string;
  fecha: string;
};

export type FilaImportacionError = { fila: number; motivo: string; contenido?: string };

export type PrevisualizacionImportacion = {
  separador: string | null;
  codificacion: string | null;
  filas_ok: FilaImportacionOk[];
  filas_error: FilaImportacionError[];
  omitidas?: FilaImportacionError[];
  duplicadas: number[];
  ya_importadas?: number[];
  error: string | null;
};

export type EmpresaBusquedaSeguimiento = {
  ticker: string;
  nombre: string | null;
  corto: string | null;
  sector: string | null;
};

export type HistoriaEmpresa = "lista" | "cargando" | "no_disponible";

export type PuntoSerieEmpresa = { dia: string; cierre: string | number };

export type SerieEmpresaApi = {
  d: string[];
  t: string[];
  p: string[];
  previo: string | null;
  sesion: string | null;
};

export type RangoEmpresa = {
  minimo: string | number | null;
  maximo: string | number | null;
  posicion_pct: string | number | null;
};

export type MediasEmpresa = {
  media_50: string | number | null;
  dif_50_pct: string | number | null;
  media_200: string | number | null;
  dif_200_pct: string | number | null;
};

export type NotasEmpresa = {
  negocio: string | number | null;
  precio: string | number | null;
  deuda: string | number | null;
  pronto: string | number | null;
  dia: string | null;
};

export type MetricaEmpresa = {
  valor: string | number | null;
  sector: string | number | null;
};

export const CLAVES_METRICAS_EMPRESA = [
  "per", "per_previsto", "valor_contable",
  "margen_neto", "roe", "crecimiento_ventas",
  "deuda_capital", "liquidez",
  "dividendo", "reparto",
  "beta",
  "capitalizacion", "margen_bruto", "margen_operativo",
  "crecimiento_beneficios", "caja_libre", "peg", "ev_ebitda", "beneficio_accion",
] as const;

export type ClaveMetricaEmpresa = (typeof CLAVES_METRICAS_EMPRESA)[number];

export type EmpresaFichaSeguimiento = {
  ticker: string;
  nombre: string | null;
  corto: string | null;
  sector: string | null;
  precio: string | number | null;
  precio_dia: string | null;
  historia: HistoriaEmpresa;
  serie: PuntoSerieEmpresa[];
  rango: RangoEmpresa | null;
  medias: MediasEmpresa | null;
  notas: NotasEmpresa | null;
  fundamentales_dia: string | null;
  metricas: Partial<Record<ClaveMetricaEmpresa, MetricaEmpresa | null>>;
};

/** Buscador del catálogo comprable: lo que ofrece se puede guardar después. */
export function buscarEmpresaSeguimiento(
  q: string, senal?: AbortSignal,
): Promise<EmpresaBusquedaSeguimiento[] | string> {
  return llamar<EmpresaBusquedaSeguimiento[]>(
    `/liga/yo/seguimiento/empresas/buscar?q=${encodeURIComponent(q)}`, { signal: senal },
  );
}

/** Ficha de empresa en Seguimiento: histórico, notas y fundamentales con mediana sectorial. */
export function getEmpresaSeguimiento(
  ticker: string, senal?: AbortSignal,
): Promise<EmpresaFichaSeguimiento | string> {
  return llamar<EmpresaFichaSeguimiento>(
    `/liga/yo/seguimiento/empresas/${encodeURIComponent(ticker.trim().toUpperCase())}`,
    { signal: senal },
  );
}

/** Serie de precio de una empresa: intradía del día o histórico mensual completo. */
/** Calienta la curva de una empresa antes de abrirla, con las mismas claves que usa su ficha. */
export function precargarEmpresaSeguimiento(ticker: string): void {
  const t = ticker.trim().toUpperCase();
  if (!t) return;
  precargar(`seguimiento:empresa-serie:${t}:dia`, (senal) => getSerieEmpresa(t, "dia", senal));
  precargar(`seguimiento:empresa-serie:${t}:total`, (senal) => getSerieEmpresa(t, "total", senal));
}

export function getSerieEmpresa(
  ticker: string, per: "dia" | "total", senal?: AbortSignal,
): Promise<SerieEmpresaApi | string> {
  return llamar<SerieEmpresaApi>(
    `/liga/yo/seguimiento/empresas/${encodeURIComponent(ticker.trim().toUpperCase())}/serie?per=${per}`,
    { signal: senal },
  );
}

type IdOut = components["schemas"]["app__liga__rutas_seguimiento__IdOut"];
type OkOut = components["schemas"]["OkOut"];

export function getResumenSeguimiento(senal?: AbortSignal): Promise<SeguimientoResumen | string> {
  return llamar<SeguimientoResumen>("/liga/yo/seguimiento", { signal: senal });
}

export function crearCartera(nombre: string, estrategiaId: string | null): Promise<IdOut | string> {
  return llamar<IdOut>("/liga/yo/seguimiento/carteras", {
    method: "POST",
    body: JSON.stringify({ nombre, estrategia_id: estrategiaId }),
  });
}

export function editarCartera(
  id: string, cambios: { nombre?: string; estrategia_id?: string | null },
): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/carteras/${id}`, {
    method: "PATCH",
    body: JSON.stringify(cambios),
  });
}

export function borrarCartera(id: string): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/carteras/${id}`, { method: "DELETE" });
}

export function getDetalleCartera(id: string, senal?: AbortSignal): Promise<CarteraDetalle | string> {
  return llamar<CarteraDetalle>(`/liga/yo/seguimiento/carteras/${id}`, { signal: senal });
}

export function getSerieCartera(
  id: string, per: PeriodoSerie, senal?: AbortSignal,
): Promise<SerieCartera | string> {
  return llamar<SerieCartera>(`/liga/yo/seguimiento/carteras/${id}/serie?per=${per}`, { signal: senal });
}

export function crearCompra(
  carteraId: string, datos: { ticker: string; acciones: string; precio: string; fecha: string },
): Promise<IdOut | string> {
  return llamar<IdOut>(`/liga/yo/seguimiento/carteras/${carteraId}/compras`, {
    method: "POST",
    body: JSON.stringify(datos),
  });
}

export function editarCompra(
  carteraId: string,
  compraId: string,
  datos: { acciones: string; precio: string; fecha: string },
): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/carteras/${carteraId}/compras/${compraId}`, {
    method: "PATCH",
    body: JSON.stringify(datos),
  });
}

export function borrarCompra(carteraId: string, compraId: string): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/carteras/${carteraId}/compras/${compraId}`, {
    method: "DELETE",
  });
}

export function crearMovimiento(
  carteraId: string,
  datos: {
    tipo: TipoMovimiento; ticker: string;
    acciones?: string; precio?: string; importe?: string; fecha: string;
  },
): Promise<IdOut | string> {
  return llamar<IdOut>(`/liga/yo/seguimiento/carteras/${carteraId}/movimientos`, {
    method: "POST",
    body: JSON.stringify(datos),
  });
}

export function editarMovimiento(
  carteraId: string,
  movId: string,
  datos: { acciones?: string; precio?: string; importe?: string; fecha: string },
): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/carteras/${carteraId}/movimientos/${movId}`, {
    method: "PATCH",
    body: JSON.stringify(datos),
  });
}

export function borrarMovimiento(carteraId: string, movId: string): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/carteras/${carteraId}/movimientos/${movId}`, {
    method: "DELETE",
  });
}

export function getCoincidencias(carteraId: string, senal?: AbortSignal): Promise<Coincidencias | string> {
  return llamar<Coincidencias>(
    `/liga/yo/seguimiento/carteras/${carteraId}/coincidencias`, { signal: senal });
}

export function crearLista(nombre: string): Promise<IdOut | string> {
  return llamar<IdOut>("/liga/yo/seguimiento/listas", {
    method: "POST",
    body: JSON.stringify({ nombre }),
  });
}

export function editarLista(id: string, nombre: string): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/listas/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ nombre }),
  });
}

export function borrarLista(id: string): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/listas/${id}`, { method: "DELETE" });
}

export function anadirItem(listaId: string, ticker: string): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/listas/${listaId}/items`, {
    method: "POST",
    body: JSON.stringify({ ticker }),
  });
}

export function quitarItem(listaId: string, ticker: string): Promise<OkOut | string> {
  return llamar<OkOut>(`/liga/yo/seguimiento/listas/${listaId}/items/${encodeURIComponent(ticker)}`, {
    method: "DELETE",
  });
}

/** Sobrevive al cierre de la pestaña: keepalive con la sesión ya conocida. */
function opcionesKeepalive(token: string | null): RequestInit {
  return {
    keepalive: true, cache: "no-store",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Accept-Language": browserLocale(),
    },
  };
}

// Cada ruta va escrita entera: la prueba de contrato comprueba que el backend la sirve.
export async function borrarCompraKeepalive(
  carteraId: string, compraId: string, token: string | null,
): Promise<Response> {
  return fetchPrivado(`${API_URL}/liga/yo/seguimiento/carteras/${carteraId}/compras/${compraId}`,
    { method: "DELETE", ...opcionesKeepalive(token) });
}

export async function borrarMovimientoKeepalive(
  carteraId: string, movId: string, token: string | null,
): Promise<Response> {
  return fetchPrivado(`${API_URL}/liga/yo/seguimiento/carteras/${carteraId}/movimientos/${movId}`,
    { method: "DELETE", ...opcionesKeepalive(token) });
}

export async function quitarItemKeepalive(
  listaId: string, ticker: string, token: string | null,
): Promise<Response> {
  return fetchPrivado(`${API_URL}/liga/yo/seguimiento/listas/${listaId}/items/${encodeURIComponent(ticker)}`,
    { method: "DELETE", ...opcionesKeepalive(token) });
}

/** Sube el CSV o Excel como multipart; devuelve la vista previa o el mensaje de error. */
export async function previsualizarImportacion(
  fichero: File,
  carteraId?: string | null,
): Promise<PrevisualizacionImportacion | string> {
  const sesion = await tokenSesion();
  if (!sesion) return browserText("system_session_expired");
  try {
    const cuerpo = new FormData();
    cuerpo.append("fichero", fichero);
    // Con cartera destino, la vista previa contrasta las ventas con lo que ya tenia.
    if (carteraId) cuerpo.append("cartera_id", carteraId);
    const res = await fetchPrivado(`${API_URL}/liga/yo/seguimiento/importar/previsualizar`, {
      method: "POST",
      body: cuerpo,
      cache: "no-store",
      headers: { Authorization: `Bearer ${sesion.token}`, "Accept-Language": browserLocale() },
    });
    if (res.status === 401) {
      void sesionCaducada();
      return browserText("system_session_expired");
    }
    const datos = await res.json().catch(() => null) as unknown;
    if (res.ok) return datos as PrevisualizacionImportacion;
    const detalle = (datos as { detail?: unknown } | null)?.detail;
    return typeof detalle === "string" ? detalle : browserText("system_offline");
  } catch {
    return browserText("system_offline");
  }
}

export function confirmarImportacion(
  nombre: string, filas: readonly FilaImportacionOk[], carteraId: string | null = null,
): Promise<ImportarResultado | string> {
  return llamar<ImportarResultado>("/liga/yo/seguimiento/importar", {
    method: "POST",
    body: JSON.stringify({
      nombre,
      ...(carteraId ? { cartera_id: carteraId } : {}),
      filas: filas.map((f) => ({
        fila: f.fila, ticker: f.ticker, tipo: f.tipo ?? "compra",
        acciones: f.acciones, precio: f.precio,
        ...(f.importe ? { importe: f.importe } : {}),
        fecha: f.fecha,
      })),
    }),
  });
}
