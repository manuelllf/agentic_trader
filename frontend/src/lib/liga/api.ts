import { fijar, invalidar, obtener, promesaPrecarga } from "./cache";
import { browserText } from "../../i18n/browser";
// Cliente de la API de la liga (`/liga/*`). Manda el token de Supabase; las salas usan lib/api.ts.
import type { OAuthGrant, SupabaseClient } from "@supabase/supabase-js";
import type { components } from "@vennett/liga-contrato/liga";
import type { EvidenciaFormacion } from "./evidencia";
import { avisarError } from "./errores";
import { sesionCaducada, tokenSesion } from "./supabase";
import { browserLocale, type Locale } from "../../i18n/locale";

import { API_URL } from "@/lib/apiOrigen";

export type Yo = {
  pendiente: boolean;
  alias: string;
  plan: "gratis" | "pro";
  puede_crear_liga: boolean;
  pase_liga?: boolean;
  plan_pago?: "mensual" | "media_temporada" | "temporada" | null;
  plan_pago_hasta?: string | null;
  roles: string[];
  admin: boolean;
  aal2: boolean;
  idioma?: Locale | null;
  edad_declarada?: boolean;
  avisos_correo?: boolean;
  correo_avisos?: string | null;
};

export async function guardarIdioma(idioma: Locale, owner: string): Promise<{ idioma: Locale } | string> {
  const sesion = await tokenSesion();
  if (!sesion || sesion.uid !== owner) return SIN_SESION();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetchPrivado(`${API_URL}/liga/yo/idioma`, {
      method: "PUT", cache: "no-store", signal: controller.signal,
      headers: { Authorization: `Bearer ${sesion.token}`, "Content-Type": "application/json",
        "Accept-Language": browserLocale() },
      body: JSON.stringify({ idioma }),
    });
    if (response.ok) return await response.json() as { idioma: Locale };
    return SIN_RED();
  } catch { return SIN_RED(); }
  finally { clearTimeout(timeout); }
}

/** Entrar con el nombre de usuario: el backend busca el correo (nunca llega aquí) y devuelve la
 *  sesión, que se instala en el cliente de Supabase. null si ha ido bien; si no, el motivo. */
export async function entrarConAlias(
  sb: SupabaseClient, usuario: string, clave: string,
): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/liga/entrar`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept-Language": browserLocale() },
      body: JSON.stringify({ usuario: usuario.trim(), clave }),
      cache: "no-store",
    });
  } catch {
    return browserText("system_signin_failed");
  }
  if (!res.ok) {
    const cuerpo = (await res.json().catch(() => ({}))) as { detail?: string };
    return cuerpo.detail ?? browserText("system_signin_failed");
  }
  const sesion = (await res.json()) as { access_token: string; refresh_token: string };
  const { error } = await sb.auth.setSession(sesion);
  return error ? browserText("system_signin_failed") : null;
}

/** Cambia el alias. Devuelve el perfil nuevo o el motivo por el que no se pudo. */
export async function cambiarAlias(alias: string): Promise<Yo | string> {
  const sesion = await tokenSesion();
  if (!sesion) return browserText("system_session_expired");
  try {
    const res = await fetchPrivado(`${API_URL}/liga/yo`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${sesion.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ alias }),
      cache: "no-store",
    });
    if (res.ok) return (await res.json()) as Yo;
    const cuerpo = (await res.json().catch(() => ({}))) as { detail?: unknown };
    return typeof cuerpo.detail === "string" ? cuerpo.detail : browserText("system_save_failed");
  } catch {
    return browserText("system_save_failed");
  }
}

export async function aceptarTerminos(): Promise<Yo | string> {
  const sesion = await tokenSesion();
  if (!sesion) return browserText("system_session_expired");
  try {
    const res = await fetchPrivado(`${API_URL}/liga/yo/terminos`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sesion.token}` },
      cache: "no-store",
    });
    if (res.ok) {
      const yo = (await res.json()) as Yo;
      // La copia guardada aún dice «pendiente»: sin cambiarla, la pantalla siguiente vuelve a pedir lo mismo.
      fijar("yo", yo);
      return yo;
    }
    const cuerpo = (await res.json().catch(() => ({}))) as { detail?: unknown };
    return typeof cuerpo.detail === "string" ? cuerpo.detail : browserText("system_save_failed");
  } catch {
    return browserText("system_save_failed");
  }
}

/** Quién eres según el backend; null sin sesión o sin perfil, y lanza si no responde. */
/** Respuesta de recuperación 2FA con el estado HTTP a la vista: la pantalla distingue
 *  «ya hay una pendiente» (con su fecha), admin y fallo sin adivinar por el texto. */
export type ResultadoRecuperacion =
  | { estado: "ok"; listaEn?: string }
  | { estado: "pendiente"; listaEn: string }
  | { estado: "admin" }
  | { estado: "no_valido" }
  | { estado: "error"; mensaje: string };

async function recuperacion2fa(ruta: string, cuerpo: Record<string, string>): Promise<ResultadoRecuperacion> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const sesion = await tokenSesion(ctrl.signal);
    const res = await fetch(`${API_URL}${ruta}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Language": browserLocale(),
        ...(sesion ? { Authorization: `Bearer ${sesion.token}` } : {}),
      },
      body: JSON.stringify(cuerpo),
      signal: ctrl.signal,
      cache: "no-store",
    });
    const datos = (await res.json().catch(() => null)) as
      { lista_en?: string; detail?: string | { mensaje?: string; lista_en?: string } } | null;
    if (res.ok) return { estado: "ok", listaEn: datos?.lista_en };
    if (res.status === 403 && ruta.endsWith("/solicitar")) return { estado: "admin" };
    if (res.status === 403 && ruta.endsWith("/ejecutar")) return { estado: "no_valido" };
    if (res.status === 409 && ruta.endsWith("/solicitar")
      && typeof datos?.detail === "object" && datos.detail?.lista_en) {
      return { estado: "pendiente", listaEn: datos.detail.lista_en };
    }
    const detalle = typeof datos?.detail === "string" ? datos.detail : undefined;
    if (res.status >= 500) avisarError(detalle ?? SIN_RED());
    return { estado: "error", mensaje: detalle ?? SIN_RED() };
  } catch {
    return { estado: "error", mensaje: SIN_RED() };
  } finally {
    clearTimeout(timer);
  }
}

/** Solicita la recuperación por correo (sesión `aal1`). La fecha de vuelta viene en `listaEn`. */
export function solicitarRecuperacion(): Promise<ResultadoRecuperacion> {
  return recuperacion2fa("/liga/recuperacion/solicitar", {});
}

/** Cancela con el token del correo del enlace (sin sesión hace falta) o con la sesión `aal2`. */
export function cancelarRecuperacion(token: string): Promise<ResultadoRecuperacion> {
  return recuperacion2fa("/liga/recuperacion/cancelar", { token });
}

/** Ejecuta con el token final y la sesión `aal1` ya puesta. */
export function ejecutarRecuperacion(token: string): Promise<ResultadoRecuperacion> {
  return recuperacion2fa("/liga/recuperacion/ejecutar", { token });
}

export async function getYo(): Promise<Yo | null> {
  // El arranque ya pudo pedirlo en paralelo a la pantalla: si vino bien, no se repite.
  const precargado = promesaPrecarga<Yo | null>("yo");
  if (precargado) {
    const datos = await precargado.catch(() => null);
    if (datos && typeof datos === "object") return datos;
  }
  const resultado = await llamar<Yo | null>("/liga/yo");
  if (resultado === SIN_SESION() || resultado === null) return null;
  if (typeof resultado === "string") throw new Error(resultado);
  return resultado;
}

// ---- Estrategias (crear/editar, receta, pruebas, ficha...) -------------------------------------
//
// Mensajes de error: el `detail` que manda la API ya está en castellano y se enseña tal cual
// (DESIGN.md §10); `SIN_SESION()`/`SIN_RED()` son los únicos que inventamos aquí.

const SIN_SESION = () => browserText("system_session_expired");
const SIN_RED = () => browserText("system_offline");

// El aviso de la puerta aal2 vive en avisoAal2.ts (único sitio); se reexporta por compatibilidad.
export { EVENTO_FALTA_AAL2, avisarFaltaAal2, fetchPrivado } from "./avisoAal2";
import { fetchPrivado } from "./avisoAal2";

export type Escudo = {
  forma: "circulo" | "escudo" | "hexagono";
  dibujo: "liso" | "mitades" | "diagonal" | "franja";
  color1: string;
  color2: string | null;
  iniciales: string | null;
};

export type EstadoEstrategia = "borrador" | "apuntada" | "jugando" | "retirada" | string;

export type Estrategia = {
  id: string;
  nombre: string;
  escudo: Escudo;
  visibilidad: "privada" | "publicada";
  declara_posiciones: "si" | "no" | null;
  destacable: boolean;
  estado: EstadoEstrategia;
  cada_dia_1: "revisar" | "mantener";
  oculta: boolean;
  receta_id: number | null;
  opta_premio: boolean;
  creada: string;
  actualizada: string;
};

export type ParametroRegla = {
  nombre: string;
  etiqueta: string;
  tipo: string;
  minimo: number | null;
  maximo: number | null;
  paso: number | null;
  defecto: number | string | null;
  opcional?: boolean;
  valores?: number[];
};

export type EmpresaCatalogo = { ticker: string; nombre: string; disponible: boolean };

export type ReglaCatalogo = {
  clave: string;
  titulo: string;
  grupo?: string;
  ofrecida?: boolean;
  frase?: string;
  frase_parcial?: string;
  ayuda?: string;
  forma?: "numero" | "fija" | "tamano" | "sectores" | "empresas" | "lista";
  unidad?: string;
  tope?: boolean;
  suma?: boolean;
  empresas?: EmpresaCatalogo[];
  parametros: ParametroRegla[];
};

export type EstiloCatalogo = {
  clave: string; reglas: ReglaElegida[]; pesos: Record<string, number>;
  n_empresas: number; reparto: string; max_por_sector: number;
};

export type Mercado = {
  foto_id: number; notas_del: string | null; n: number;
  estilos: Record<string, { pasan: number; entran: number }>;
  reglas?: Record<string, { cobertura: number; mediana: number | null; histograma: number[]; sola: number }>;
  bandas?: Record<string, number>;
};

export type Catalogo = {
  presets: Record<string, Record<string, number>>;
  estilos: EstiloCatalogo[];
  version: number;
  sectores: Record<string, string>;
  reglas: ReglaCatalogo[];
  pesos: { claves: string[]; etiquetas: Record<string, string>; maximo: number; paso: number };
  n_empresas: number[];
  repartos: string[];
  max_por_sector: number;
  max_excluidas: number;
};

export type ReglaElegida = { clave: string; params: Record<string, unknown> };

export type Receta = {
  id: number;
  idea: string | null;
  reglas: ReglaElegida[];
  excluidas: string[];
  catalogo_version: number;
  pregunta: string | null;
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
  creada: string;
};

export type RecetaEntrada = {
  idea?: string | null;
  reglas: ReglaElegida[];
  excluidas: string[];
  pregunta?: string | null;
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
};

export type EmpresaElegida = {
  ticker: string;
  nombre: string | null;
  corto?: string | null;
  sector: string | null;
  peso: number;
  porque: string;
  nota?: number;
  mejor?: string | null;
  /** Las cuatro notas de 0 a 100 que forman `nota` (negocio, precio, deuda y pronto). */
  notas?: Record<string, number> | null;
};

export type EmpresaMuro = { ticker: string; nombre: string; estado: "entra" | "cumple" | "no" };

export type Prueba = {
  id: string;
  foto_id: number;
  scan_run_id: number;
  plan_b: boolean;
  catalogo_version: number;
  evaluadas: number;
  pasan: number;
  elegidas: EmpresaElegida[];
  saltadas_por_sector: number;
  sin_peso: number;
  sin_notas: number;
  sin_respuesta: number;
  caja_pct: number;
  // Solo si se probó «con tu pregunta» (F6-B).
  pregunta_desde_cache?: number | null;
  pregunta_nuevas?: number | null;
  creditos_cobrados?: number | null;
};

/** Counts and portfolio previewed from the latest saved market photo; this never creates a test. */
export type MetricasCartera = Record<"per" | "margen_operativo" | "crecimiento" | "dividendo_medio" | "beta", number | null>;
export type PerfilCartera = {
  cartera: MetricasCartera; mercado: MetricasCartera;
  tamanos: Record<string, number>;
  sectores: { sector: string; peso: number; cuota_mercado: number }[];
};
export type AvisoCartera = { codigo: "caja" | "concentracion" | "sin_sector" | "pocas";
  huecos?: number; pct?: number; sector?: string | null; cuota?: number; n?: number };
export type PreviewSeleccion = {
  perfil?: PerfilCartera | null;
  avisos?: AvisoCartera[];
  por_regla?: { clave: string; sola: number; sin_ella: number; detalle: string }[];
  catalogo_version: number;
  sin_peso: number | null;
  explicacion: string | null;
  estado: "disponible" | "incompleto" | "sin_datos";
  mensaje: string;
  plan_b: boolean | null;
  foto_id: number | null;
  scan_run_id: number | null;
  evaluadas: number | null;
  cumplen_reglas: number | null;
  candidatas_ordenadas: number | null;
  seleccionadas: number | null;
  sin_notas: number | null;
  sin_respuesta: number | null;
  saltadas_por_sector: number | null;
  caja_pct: number | null;
  elegidas: EmpresaElegida[];
  conocidas?: EmpresaMuro[];
};

export type PorQue = components["schemas"]["PorQueOut"];
export type EmpresaBusqueda = { ticker: string; nombre: string | null; corto?: string | null; sector: string | null };

export type JornadaFicha = {
  numero: number; jornada_total: number; rentabilidad: number | null; sp500: number | null;
  dia_base?: string | null; dia_fin?: string | null;
};
// Omega: sus cinco huecos pesan igual y llevan precio y rentabilidad desde la entrada.
export type Posicion = {
  ticker: string; nombre?: string | null; peso: number | null; entrada_dia?: string | null;
  numero?: number | null; entrada_precio?: number | null; salida_dia?: string | null;
  salida_precio?: number | null; precio?: number | null; retorno?: number | null;
};
export type MercadoFicha = {
  desde: string; dia: string; consultado: string | null; en_vivo: boolean;
  rentabilidad: number | null; sp500: number | null; diferencia: number | null;
  empresas: Record<string, { precio: number | null; rentabilidad: number | null; dia: string | null } | null>;
};

export type Ficha = {
  id: string;
  nombre: string;
  escudo: Escudo;
  casa: "alpha" | "omega" | "lambda" | null;
  autor: string | null;
  estado: string;
  visibilidad: string;
  es_dueno: boolean;
  jornadas: JornadaFicha[];
  receta: Receta | null;
  posiciones: Posicion[];
  rendimiento?: RendimientoFicha | null;
  mercado?: MercadoFicha | null;
  casa_metodologia?: { resumen: string; pasos: { titulo: string; texto: string }[] } | null;
  cada_dia_1?: "revisar" | "mantener" | null;
};

export type RendimientoFicha = {
  estado: "disponible" | "sin_datos" | "privado";
  metodologia: string;
  oficial_hasta: string | null;
  provisional_hasta: string | null;
  incompleta?: boolean;
  evidencia?: EvidenciaFormacion | null;
  serie: { dia: string; estrategia: number; sp500: number; provisional: boolean; salto?: boolean;
    jornada?: number | null; jornada_total?: number | null }[];
  metricas: { sharpe: number | null; sortino: number | null; volatilidad: number | null;
    max_drawdown: number | null; observaciones: number } | null;
  /** Qué sumó o restó cada empresa en la última jornada; `null` si falta algún precio. */
  aportes?: AportesFicha | null;
};

export type SerieDiaFicha = {
  d: string[];
  t: string[];
  e: string[];
  s: string[];
};

export type AportesFicha = {
  numero: number;
  total: number | null;
  oficial: boolean;
  dia: string;
  rentabilidad: number;
  filas: { ticker: string; peso: number; rentabilidad: number; aporte: number }[];
};

export type ContenidoBorrador = {
  nombre: string; idea: string; etapa: number; escudo: Escudo; receta: RecetaEntrada;
  interpretacion?: InterpretacionIdea[];
  visibilidad: "privada" | "publicada"; declara_posiciones: "si" | "no" | null;
  cada_dia_1: "revisar" | "mantener";
};
export type BorradorGuardado = { revision: number; contenido: ContenidoBorrador; actualizado: string };
export const leerBorrador = (clave: string, senal?: AbortSignal) =>
  llamar<BorradorGuardado | null>(`/liga/borradores/${clave}`, { signal: senal });
export const guardarBorrador = (clave: string, revision: number, contenido: ContenidoBorrador, usuario?: string) =>
  llamar<BorradorGuardado>(`/liga/borradores/${clave}`, {
    method: "PUT", body: JSON.stringify({ revision, contenido }),
  }, true, 15_000, usuario);
export const borrarBorrador = (clave: string, revision: number) =>
  llamar<void>(`/liga/borradores/${clave}?revision=${revision}`, { method: "DELETE" });
export const vincularBorrador = (id: string, revision: number) =>
  llamar<void>(`/liga/borradores/nueva/vincular/${id}?revision=${revision}`, { method: "POST" });

export async function llamar<T>(
  ruta: string,
  opciones: RequestInit = {},
  conSesion: boolean | "opcional" = true,
  timeout = opciones.method && opciones.method !== "GET" ? 60000 : 15000,
  usuarioEsperado?: string,
): Promise<T | string> {
  const ctrl = new AbortController();
  const abortar = () => ctrl.abort();
  opciones.signal?.addEventListener("abort", abortar, { once: true });
  if (opciones.signal?.aborted) ctrl.abort();
  let agotado = false;
  const timer = setTimeout(() => { agotado = true; ctrl.abort(); }, timeout);
  try {
  const cabeceras: Record<string, string> = { "Accept-Language": browserLocale(),
    ...(opciones.headers as Record<string, string> ?? {}) };
  if (conSesion) {
    const sesion = await tokenSesion(ctrl.signal);
    if (!sesion && conSesion === true) return SIN_SESION();
    if (sesion) {
      if (usuarioEsperado && sesion.uid !== usuarioEsperado) return browserText("system_account_changed");
      cabeceras.Authorization = `Bearer ${sesion.token}`;
    }
  }
  if (opciones.body) cabeceras["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetchPrivado(`${API_URL}${ruta}`, { ...opciones, signal: ctrl.signal, headers: cabeceras, cache: "no-store" });
  } catch (err) {
    if (agotado) return browserText("system_request_timeout");
    // Una petición cancelada a propósito (AbortController, p. ej. el buscador) no es un error de
    // red: se deja subir para que quien la canceló la distinga de una respuesta real.
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    // Sin internet no hay nada que reportar: el aviso es para cuando el fallo es nuestro.
    if (typeof navigator === "undefined" || navigator.onLine) avisarError(SIN_RED());
    return SIN_RED();
  }
  if (res.status === 401 && cabeceras.Authorization) {
    void sesionCaducada();
    return SIN_SESION();
  }
  if (res.status === 204) return undefined as T;
  if (ruta === "/liga/yo" && res.status === 404) return null as T;
  if (ruta.startsWith("/liga/catalogo/mercado") && [404, 409].includes(res.status)) return null as T;
  const cuerpo = await res.json();
  if (res.ok) return cuerpo as T;
  const detalle = (cuerpo as { detail?: unknown } | null)?.detail;
  const mensaje = typeof detalle === "string" ? detalle : SIN_RED();
  // Un 5xx es un fallo nuestro: además del mensaje en su pantalla, sale el aviso para reportarlo.
  if (res.status >= 500) avisarError(mensaje);
  return mensaje;
  } catch (err) {
    if (opciones.signal?.aborted) throw err;
    return agotado ? browserText("system_request_timeout") : SIN_RED();
  } finally {
    clearTimeout(timer);
    opciones.signal?.removeEventListener("abort", abortar);
  }
}

/** Catálogo de reglas, pesos y opciones de la receta. Público: no hace falta sesión. */
export async function getCatalogo(): Promise<Catalogo | string> {
  return llamar<Catalogo>("/liga/catalogo?estilos_nuevos=true", {}, false);
}

/** Catálogo ampliado con frases, listas cerradas y reglas de la BD (Mías y Crear). */
export async function getCatalogoAmpliado(senal?: AbortSignal): Promise<Catalogo | string> {
  return llamar<Catalogo>("/liga/catalogo?ampliado=true&estilos_nuevos=true", { signal: senal }, false);
}

/** Lectura directa para `obtener` y `precargar`: si guardara en la caché por su cuenta, se esperaría a sí misma. */
export async function getMercadoAmpliado(senal?: AbortSignal): Promise<Mercado | null> {
  const resultado = await llamar<Mercado | null>("/liga/catalogo/mercado?ampliado=true", { signal: senal });
  if (typeof resultado === "string") throw new Error(resultado);
  return resultado;
}

export async function misEstrategias(senal?: AbortSignal): Promise<Estrategia[] | string> {
  return llamar<Estrategia[]>("/liga/estrategias", { signal: senal });
}

export async function verEstrategia(id: string): Promise<Estrategia | string> {
  return llamar<Estrategia>(`/liga/estrategias/${id}`);
}

export async function crearEstrategia(
  nombre: string, escudo: Escudo,
): Promise<Estrategia | string> {
  return llamar<Estrategia>("/liga/estrategias", {
    method: "POST", body: JSON.stringify({ nombre, escudo }),
  });
}

export type EstrategiaPatch = Partial<{
  nombre: string;
  forma: Escudo["forma"];
  dibujo: Escudo["dibujo"];
  color1: string;
  color2: string;
  iniciales: string | null;
  visibilidad: "privada" | "publicada";
  declara_posiciones: "si" | "no";
  cada_dia_1: "revisar" | "mantener";
}>;

// Ficha y estrategia comparten datos con las pantallas de edición: toda escritura los invalida.
function invalidarEstrategia(id: string): void {
  // La ventana guarda la cartera ya formada: al editar, apuntar o cambiar la regla también cambia.
  invalidar(`ficha:${id}`, `estrategia:${id}`, `edicion:${id}`, "ventana");
}

export async function actualizarEstrategia(
  id: string, cambios: EstrategiaPatch,
): Promise<Estrategia | string> {
  const r = await llamar<Estrategia>(`/liga/estrategias/${id}`, {
    method: "PATCH", body: JSON.stringify(cambios),
  });
  if (typeof r !== "string") invalidarEstrategia(id);
  return r;
}

export async function borrarEstrategia(id: string): Promise<true | string> {
  const r = await llamar<undefined>(`/liga/estrategias/${id}`, { method: "DELETE" });
  if (typeof r !== "string") invalidarEstrategia(id);
  return typeof r === "string" ? r : true;
}

export async function crearReceta(
  id: string, receta: RecetaEntrada,
): Promise<Receta | string> {
  const r = await llamar<Receta>(`/liga/estrategias/${id}/receta`, {
    method: "POST", body: JSON.stringify(receta),
  });
  if (typeof r !== "string") invalidarEstrategia(id);
  return r;
}

export async function apuntar(id: string): Promise<Estrategia | string> {
  const r = await llamar<Estrategia>(`/liga/estrategias/${id}/apuntar`, { method: "POST" });
  if (typeof r !== "string") {
    invalidarEstrategia(id);
    invalidar("portada", "seguimiento");
  }
  return r;
}

export async function desapuntar(id: string): Promise<Estrategia | string> {
  const r = await llamar<Estrategia>(`/liga/estrategias/${id}/desapuntar`, { method: "POST" });
  if (typeof r !== "string") {
    invalidarEstrategia(id);
    invalidar("portada", "seguimiento");
  }
  return r;
}

export async function cadaDia1(
  id: string, opcion: "revisar" | "mantener",
): Promise<Estrategia | string> {
  const r = await llamar<Estrategia>(`/liga/estrategias/${id}/cada-dia-1`, {
    method: "POST", body: JSON.stringify({ opcion }),
  });
  if (typeof r !== "string") invalidarEstrategia(id);
  return r;
}

export async function excluirEmpresa(id: string, ticker: string): Promise<Receta | string> {
  const r = await llamar<Receta>(`/liga/estrategias/${id}/exclusiones/${encodeURIComponent(ticker)}`, {
    method: "POST",
  });
  if (typeof r !== "string") invalidarEstrategia(id);
  return r;
}

export async function quitarExclusion(id: string, ticker: string): Promise<Receta | string> {
  const r = await llamar<Receta>(`/liga/estrategias/${id}/exclusiones/${encodeURIComponent(ticker)}`, {
    method: "DELETE",
  });
  if (typeof r !== "string") invalidarEstrategia(id);
  return r;
}

/** Una estrategia en la ventana de cambios: desde el corte hasta que abre la jornada. */
export interface EmpresaVentana { ticker: string; nombre: string | null; corto?: string | null; sector: string | null; peso: number | string }
export interface Ventana {
  estrategia_id: string;
  fase: "formando" | "cambios" | "siguiente";
  jornada_id: number;
  cierra: string;
  cartera: EmpresaVentana[];
  proxima?: EmpresaVentana[] | null;
  motivos?: Record<string, string>;
  quitadas: { ticker: string; nombre: string | null }[];
  quitadas_formacion: string[];
}

export async function miVentana(senal?: AbortSignal): Promise<Ventana[] | string> {
  return llamar<Ventana[]>("/liga/estrategias/ventana", { signal: senal });
}

export async function volverALaFormacion(id: string): Promise<Receta | string> {
  const r = await llamar<Receta>(`/liga/estrategias/${id}/formacion/volver`, { method: "POST" });
  if (typeof r !== "string") invalidarEstrategia(id);
  return r;
}

export async function probarEstrategia(
  id: string, conPregunta?: { idempotencia: string },
): Promise<Prueba | string> {
  return llamar<Prueba>(`/liga/estrategias/${id}/pruebas`, {
    method: "POST",
    body: JSON.stringify(conPregunta ? { con_pregunta: true, ...conPregunta } : {}),
  }, true, 210000);
}

/** Read-only preview of a draft recipe against saved data; the abort signal drops stale edits.
 *  Con `soloElegidas` el servidor devuelve solo la cartera elegida, sin el resto de cálculos. */
export async function previsualizarSeleccion(
  receta: RecetaEntrada & { ticker?: string; usar_frescas?: boolean; muro?: boolean }, signal?: AbortSignal,
  opciones?: { soloElegidas?: boolean },
): Promise<PreviewSeleccion | string> {
  return llamar<PreviewSeleccion>(opciones?.soloElegidas ? "/liga/seleccion/preview?solo=elegidas" : "/liga/seleccion/preview", {
    method: "POST", body: JSON.stringify(receta), signal,
  }, true, 15000);
}

export type CostePregunta = {
  evaluadas: number;
  en_cache: number;
  faltan: number;
  creditos: number;
};

/** Coste en créditos de «Probar con tu pregunta»: cuántas de las candidatas faltan por
 *  evaluar (F6-B, plan §10). Cero créditos si la receta no tiene pregunta propia. */
export async function costeProbarConPregunta(id: string): Promise<CostePregunta | string> {
  return llamar<CostePregunta>(`/liga/estrategias/${id}/pruebas/coste`);
}

export async function porQue(id: string, ticker: string): Promise<PorQue | string> {
  return llamar<PorQue>(`/liga/estrategias/${id}/por-que/${encodeURIComponent(ticker)}`);
}

/** `senal` (AbortController) para que quien busca en un input pueda descartar una respuesta que
 *  ya no toca porque el usuario ha seguido escribiendo (ver H4 del informe de fluidez). */
export async function buscarUniverso(
  q: string, senal?: AbortSignal,
): Promise<EmpresaBusqueda[] | string> {
  return llamar<EmpresaBusqueda[]>(
    `/liga/universo/buscar?q=${encodeURIComponent(q)}`, { signal: senal },
  );
}

export async function getFicha(id: string, senal?: AbortSignal): Promise<Ficha | string> {
  return llamar<Ficha>(`/liga/fichas/${id}`, { signal: senal });
}

/** Una parte que falló llega como `{ error: true }`; `ventana` es null si se pidió sin ella. */
export type PantallaEditar = {
  estrategia: Estrategia;
  receta: Receta | null;
  ventana: Ventana[] | { error: true } | null;
  preview: PreviewSeleccion | { error: true } | null;
};

export async function getPantallaEditar(id: string, sinVentana: boolean, senal?: AbortSignal): Promise<PantallaEditar | string> {
  return llamar<PantallaEditar>(`/liga/pantalla/editar/${id}${sinVentana ? "?sin_ventana=true" : ""}`, { signal: senal });
}

export async function getFichaDia(id: string, senal?: AbortSignal): Promise<SerieDiaFicha | string> {
  return llamar<SerieDiaFicha>(`/liga/fichas/${id}/dia`, { signal: senal });
}

export type NotasEmpresa = {
  ticker: string;
  jornada: number;
  jornada_total: number;
  dia: string;
  /** Sobre 100, como la nota final; null si esa jornada no guardó el escaneo. */
  notas: Partial<Record<"negocio" | "precio" | "deuda" | "pronto", number>> | null;
};

export async function getNotasEmpresa(fichaId: string, ticker: string): Promise<NotasEmpresa | string> {
  return llamar<NotasEmpresa>(`/liga/fichas/${fichaId}/empresas/${encodeURIComponent(ticker)}`);
}

export async function copiarEstrategia(id: string): Promise<Estrategia | string> {
  return llamar<Estrategia>(`/liga/estrategias/${id}/copiar`, { method: "POST" });
}

// ---- «Leer a fondo» / «Leer mi cartera» (plan §10, F6-B) ---------------------------------------

export type Lectura = {
  id: number;
  ticker: string;
  texto: string;
  fuentes: unknown[];
  ya_comprada: boolean;
  creditos_cobrados: number;
};

export async function leerAFondo(ticker: string, idempotencia: string,
  contexto?: { estrategia_id: string; prueba_id: string }): Promise<Lectura | string> {
  return llamar<Lectura>(`/liga/lecturas/${encodeURIComponent(ticker)}`, {
    method: "POST", body: JSON.stringify({ idempotencia, ...contexto }),
  }, true, 210000);
}

export async function lecturasCompradas(estrategiaId: string, pruebaId: string): Promise<Lectura[] | string> {
  return llamar<Lectura[]>(`/liga/estrategias/${estrategiaId}/lecturas?prueba_id=${encodeURIComponent(pruebaId)}`);
}

export async function verLectura(id: number): Promise<Lectura | string> {
  return llamar<Lectura>(`/liga/lecturas/${id}`);
}

export async function leerMiCartera(
  estrategiaId: string, idempotencia: string,
): Promise<{ lecturas: Lectura[]; creditos_cobrados: number } | string> {
  return llamar<{ lecturas: Lectura[]; creditos_cobrados: number }>(
    `/liga/estrategias/${estrategiaId}/lecturas`,
    { method: "POST", body: JSON.stringify({ idempotencia }) },
    true, 210000,
  );
}

// ---- Conversor: frase libre → reglas sugeridas (plan §10, F6-A) --------------------------------

export type InterpretacionIdea = {
  intencion: string;
  tipo: "exacta" | "aproximada" | "no_disponible";
  regla: string | null;
  motivo: string;
};

export type ReglaPropuestaApi = {
  clave: string;
  params: Record<string, unknown>;
  fragmento: string | null;
  detalle: string;
};

export type ConvertirResultado = {
  reglas: ReglaElegida[];
  interpretacion: InterpretacionIdea[];
  pesos: Record<string, number> | null;
  pregunta: string | null;
  quedan: number;
  propuesta?: ReglaPropuestaApi[];
  sin_aplicar?: string[];
  cumplen?: number | null;
  nombres?: Record<string, string>;
};

export async function convertirFrase(
  frase: string, estrategiaId?: string, opciones?: { ampliado?: boolean; signal?: AbortSignal },
): Promise<ConvertirResultado | string> {
  return llamar<ConvertirResultado>("/liga/convertir", {
    method: "POST",
    signal: opciones?.signal,
    body: JSON.stringify({
      frase,
      estrategia_id: estrategiaId ?? null,
      ...(opciones?.ampliado ? { ampliado: true } : {}),
    }),
  }, true, 60000);
}

export async function enviarIntencion(texto: string): Promise<string | null> {
  const resultado = await llamar<void>("/liga/intenciones", {
    method: "POST", body: JSON.stringify({ texto }),
  });
  return typeof resultado === "string" ? resultado : null;
}

// ---- Público: portada y clasificación (sin sesión, D3) ------------------------------------------

export type CasaClave = "alpha" | "omega" | "lambda";

export type EquipoPublico = {
  id: string | null;
  nombre: string;
  escudo: Escudo;
  casa: CasaClave | null;
  autor: string | null;
};

export type TemporadaPublica = {
  id: number;
  nombre: string;
  cuenta: boolean;
  estado: string;
  n_jornadas: number;
  clave: string | null;
};

export type JornadaPublica = {
  id: number;
  temporada_id: number;
  numero: number;
  dia_inicio: string;
  dia_fin: string;
  cierre_inscripcion: string;
  estado: string;
  sp_rentabilidad: number | null;
};

export type RentabilidadAcumulada = {
  rentabilidad: number;
  sp500: number;
  diferencia_pp: number;
  desde: string;
  hasta: string;
  periodos: number;
  incompleta: boolean;
};

export type FilaJornadaPublica = {
  equipo: EquipoPublico;
  rentabilidad: number | null;
  dif_sp: number | null;
  /** Rentabilidad en cada sesión de la jornada, desde 0 (en juego: provisional; cerrada: la guardada). */
  serie: number[];
};

export type JornadaDetalle = {
  jornada: JornadaPublica; total: number; filas: FilaJornadaPublica[];
  /** Jornada en juego: cifras del último cierre (`hasta`), no las oficiales. */
  provisional?: boolean; hasta?: string | null;
  actualizado?: string | null; en_vivo?: boolean; precios_pendientes?: number;
};

export type Portada = {
  temporada: TemporadaPublica | null;
  /** La temporada de `proxima`: puede no ser la visible, que es la cerrada hasta que empieza. */
  temporada_proxima?: TemporadaPublica | null;
  proxima: JornadaPublica | null;
  en_juego: JornadaPublica | null;
  ultima_cerrada: JornadaDetalle | null;
  /** Detalle de la jornada en juego cuando el servidor lo incluye en la portada. */
  jornada_en_juego?: JornadaDetalle | null;
  /** Estrategias de usuario apuntadas a la próxima jornada, y las que juegan la que está en curso. */
  apuntadas?: number;
  inscritas_en_juego?: number;
};

export type FilaClasificacion = {
  provisional?: boolean;
  posicion: number;
  equipo: EquipoPublico;
  jornadas: number;
  dif_sp: number;
  acumulado: RentabilidadAcumulada | null;
  /** Places moved up since the immediately preceding completed period. */
  movimiento: number | null;
  /** Rentabilidad acumulada al cierre de cada periodo, desde 0; la última es la de `acumulado`. */
  serie: number[];
};

/** `mias`: las del alias pedido que quedan fuera de la página, con su posición real. */
export type Clasificacion = {
  temporada: TemporadaPublica; total: number; filas: FilaClasificacion[]; mias: FilaClasificacion[];
  /** Marca del servidor cuando la respuesta ya trae las filas propias pedidas con `propias=true`. */
  propias?: boolean;
  jornada_provisional?: number | null;
  /** El S&P de la temporada: sus jornadas cerradas y, si hay una en juego, su cifra viva. */
  sp_temporada?: number | null;
};

export type ActividadItem = {
  tipo: "cambio" | "puesto";
  dia: string;
  equipo: string;
  autor: string | null;
  entradas: string[];
  salidas: string[];
  saltos: number | null;
};

export type Actividad = { temporada_id: number | null; items: ActividadItem[] };

export async function getActividad(
  opciones: { temporada?: number; limite?: number } = {},
): Promise<Actividad | string> {
  const query = new URLSearchParams();
  if (opciones.temporada !== undefined) query.set("temporada", String(opciones.temporada));
  if (opciones.limite !== undefined) query.set("limite", String(opciones.limite));
  return llamar<Actividad>(`/liga/publico/actividad${query.size ? `?${query}` : ""}`, {}, "opcional");
}

export const declararEdad = (edad: number) =>
  llamar<{ edad: number }>("/liga/yo/edad", { method: "PUT", body: JSON.stringify({ edad }) });

export async function getPortada(senal?: AbortSignal): Promise<Portada | string> {
  return llamar<Portada>("/liga/publico/portada", { signal: senal }, "opcional");
}

export async function getClasificacion(
  opciones: { temporada?: number; desde?: number; cuantos?: number; alias?: string; propias?: boolean } = {},
  senal?: AbortSignal,
): Promise<Clasificacion | string> {
  const q = new URLSearchParams();
  if (opciones.propias) q.set("propias", "true");
  if (opciones.alias) q.set("alias", opciones.alias);
  if (opciones.temporada != null) q.set("temporada", String(opciones.temporada));
  q.set("desde", String(opciones.desde ?? 0));
  q.set("cuantos", String(opciones.cuantos ?? 50));
  return llamar<Clasificacion>(`/liga/publico/clasificacion?${q.toString()}`, { signal: senal }, "opcional");
}

/** ¿La respuesta ya trae las filas propias? Un servidor anterior ignora `propias=true` y no las trae. */
export function clasificacionConPropias(clasificacion: Pick<Clasificacion, "propias" | "mias">): boolean {
  return clasificacion.propias === true || clasificacion.mias.length > 0;
}

export async function getJornadaPublica(id: number, senal?: AbortSignal): Promise<JornadaDetalle | string> {
  return llamar<JornadaDetalle>(`/liga/publico/jornada/${id}`, { signal: senal }, "opcional");
}

/** Una jornada cerrada en la tarjeta «Cómo han ido las jornadas»: un signo por estrategia frente al S&P. */
export type SignosJornada = {
  id: number; numero: number; signos: ("+" | "-" | "0")[]; ganan: number; total: number; sp: string | number | null;
};

/** Las últimas jornadas cerradas de la temporada, de la más antigua a la más reciente (la misma consulta que la app). */
export async function getJornadasRecientes(cuantas = 9): Promise<{ jornadas: SignosJornada[] } | string> {
  return llamar<{ jornadas: SignosJornada[] }>(`/liga/publico/jornadas-recientes?cuantas=${cuantas}`, {}, "opcional");
}

// ---- Ligas privadas (Pro), créditos y reportes ---------------------------------------------------

export type LigaResumen = {
  id: string;
  nombre: string;
  cupo: number;
  oculta: boolean;
  creada: string;
  es_dueno: boolean;
  codigo: string | null;
  n_miembros: number;
  /** Solo en la lista: tu resultado del mes, tu puesto en la liga, S&P 500 de esa jornada y quién va primero. */
  mio?: number | null;
  puesto?: number | null;
  sp500_mes?: number | null;
  lider?: string | null;
};

export type ResultadoJornadaLiga = {
  numero: number;
  rentabilidad: number | string;
  diferencia: number | string | null;
};

export type JornadaLiga = {
  numero: number;
  estado: string;
  sp_rentabilidad: number | string | null;
  dia_inicio: string;
  dia_fin: string;
};

export type MiembroLiga = {
  provisional?: boolean;
  alias: string;
  es_yo: boolean;
  unido: string;
  jornadas: number | null;
  dif_sp: number | null;
  acumulado: RentabilidadAcumulada | null;
  movimiento: number | null;
  estrategia: { id: string; nombre: string; visibilidad: string; escudo: Escudo } | null;
  estrategia_fija?: boolean;
  rentabilidad_mes: number | null;
  diferencia_mes: number | null;
  /** Vacías si no las puede ver quien mira: solo la persona o una estrategia publicada. */
  serie_semana: number[];
  serie_temporada: number[];
  /** Resultado del miembro en cada jornada cerrada de la temporada. */
  por_jornada?: ResultadoJornadaLiga[];
};

export type LigaDetalle = LigaResumen & {
  miembros: MiembroLiga[];
  /** Jornadas formadas y cerradas de la temporada para navegar por ellas. */
  jornadas?: JornadaLiga[];
  jornada_numero: number | null;
  jornada_total: number | null;
  datos_hasta: string | null;
  sp500_mes: number | null;
  en_vivo: boolean;
  consultado: string | null;
};

export async function misLigas(): Promise<LigaResumen[] | string> {
  return llamar<LigaResumen[]>("/liga/ligas");
}

export async function crearLiga(nombre: string, cupo?: number): Promise<LigaResumen | string> {
  return llamar<LigaResumen>("/liga/ligas", {
    method: "POST", body: JSON.stringify(cupo ? { nombre, cupo } : { nombre }),
  });
}

export async function unirseLiga(codigo: string): Promise<LigaResumen | string> {
  return llamar<LigaResumen>("/liga/ligas/unirse", {
    method: "POST", body: JSON.stringify({ codigo }),
  });
}

export async function verLiga(id: string, senal?: AbortSignal): Promise<LigaDetalle | string> {
  return llamar<LigaDetalle>(`/liga/ligas/${id}`, { signal: senal });
}

export async function salirLiga(id: string): Promise<true | string> {
  const r = await llamar<undefined>(`/liga/ligas/${id}/yo`, { method: "DELETE" });
  return typeof r === "string" ? r : true;
}

export async function rotarCodigoLiga(id: string): Promise<LigaResumen | string> {
  return llamar<LigaResumen>(`/liga/ligas/${id}/codigo`, { method: "POST" });
}

export async function expulsarDeLiga(id: string, alias: string): Promise<true | string> {
  const r = await llamar<undefined>(`/liga/ligas/${id}/miembros/${encodeURIComponent(alias)}`,
    { method: "DELETE" });
  return typeof r === "string" ? r : true;
}

export type MovimientoCredito = { id: number; importe: number; motivo: string; creado: string };
export type Creditos = { saldo: number; total: number; movimientos: MovimientoCredito[] };

export async function getCreditos(): Promise<Creditos | string> {
  return llamar<Creditos>("/liga/creditos");
}

export type TipoReporte = "alias" | "estrategia" | "liga" | "pregunta";

export async function reportar(
  tipo: TipoReporte, objetoId: string, motivo: string,
): Promise<true | string> {
  const r = await llamar<unknown>("/liga/reportes", {
    method: "POST", body: JSON.stringify({ tipo, objeto_id: objetoId, motivo }),
  });
  return typeof r === "string" ? r : true;
}

export type ActualizacionDatos = {
  estado: "en_curso" | "hecha" | "fallida";
  hechas: number; total: number; creada: string; puede_repetir_el: string;
};

export async function actualizarDatos(receta: RecetaEntrada, estrategiaId?: string): Promise<{ id: number; total: number } | string> {
  return llamar<{ id: number; total: number }>("/liga/seleccion/actualizar", {
    method: "POST", body: JSON.stringify({ ...receta, estrategia_id: estrategiaId ?? null }),
  }, true, 15000);
}

export async function getActualizacion(): Promise<ActualizacionDatos | null | string> {
  return llamar<ActualizacionDatos | null>("/liga/seleccion/actualizacion", {}, true, 15000);
}

export type PrimerosPasos = { estrategia: boolean; apuntada: boolean; jornada_cerrada: boolean };

export const getPrimerosPasos = () => llamar<PrimerosPasos>("/liga/yo/primeros-pasos");

export type TipoAviso = "cartera_lista" | "quitadas_vaciadas" | "sin_pregunta" | "cambios_cierran"
  | "empieza" | "resumen_semanal" | "resumen_cierre"
  | "primer_resultado" | "bajo_sp" | "informe_tres_meses";
export type Aviso = { id: number; tipo: string; datos: Record<string, unknown>; creado: string; caduca: string; leido: boolean };
export type ListaAvisos = { sin_leer: number; avisos: Aviso[] };

export const getAvisos = async (): Promise<ListaAvisos | string> => {
  // Igual que `getYo`: la petición del arranque manda si vino bien.
  const precargado = promesaPrecarga<ListaAvisos>("avisos-lista");
  if (precargado) {
    const datos = await precargado.catch(() => null);
    if (datos && typeof datos === "object") return datos;
  }
  return llamar<ListaAvisos>("/liga/avisos/lista");
};
export const marcarAvisosLeidos = () => llamar<ListaAvisos>("/liga/avisos/leidos", { method: "POST" });
export const guardarZonaHoraria = (zona: string) =>
  llamar<{ zona: string }>("/liga/yo/zona-horaria", { method: "PUT", body: JSON.stringify({ zona }) });

export type PermisoMcp = {
  client_id: string;
  borradores: boolean;
  actualizado_en: string;
  /** Confirmado desde una sesión aal2 (marca del servidor); null si aún no. */
  confirmado_aal2_en: string | null;
};

/** Lectura compartida de los grants: panel y hoja leen la misma clave del caché de módulo. */
export function getGrantsOAuth(sb: SupabaseClient): Promise<OAuthGrant[]> {
  return obtener("oauth-grants", async () => {
    const res = await sb.auth.oauth.listGrants();
    if (res.error || !Array.isArray(res.data)) throw new Error("grants");
    return res.data;
  });
}

export async function getPermisosMcp(): Promise<PermisoMcp[] | string> {
  try {
    return await obtener("mcp-permisos", async () => {
      const r = await llamar<PermisoMcp[]>("/liga/mcp-permisos");
      if (typeof r === "string") throw new Error(r);
      return r;
    });
  } catch (e) {
    return e instanceof Error ? e.message : "error";
  }
}

export async function guardarPermisoMcp(
  clientId: string,
  borradores: boolean,
): Promise<PermisoMcp | string> {
  const r = await llamar<PermisoMcp>(`/liga/mcp-permisos/${encodeURIComponent(clientId)}`, {
    method: "PUT",
    body: JSON.stringify({ borradores }),
  });
  if (typeof r !== "string") invalidar("mcp-permisos");
  return r;
}

/** Reconfirma un asistente ya conectado poniendo la marca aal2 (desde Cuenta > Asistentes). */
export async function confirmarPermisoMcp(clientId: string): Promise<PermisoMcp | string> {
  return llamar<PermisoMcp>(`/liga/mcp-permisos/${encodeURIComponent(clientId)}/confirmar`, {
    method: "POST",
  });
}

export async function borrarPermisoMcp(clientId: string): Promise<true | string> {
  const r = await llamar<undefined>(`/liga/mcp-permisos/${encodeURIComponent(clientId)}`, {
    method: "DELETE",
  });
  if (typeof r !== "string") invalidar("mcp-permisos");
  return typeof r === "string" ? r : true;
}
