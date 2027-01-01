// Pila de capas guardada en history.state.__vnPila (de la pantalla base a la entrada actual).
// Sobrevive a recargas y adelante/atrás sin identificadores de carga ni contadores globales.
// Conserva intactas las claves propias del router de Next.js en history.state.

const CLAVE_PILA = "__vnPila";
const PREFIJO_HOJA = "hoja:";

type EstadoPila = Record<string, unknown>;

let backPendiente: { id: string; url: string; cancelado: boolean } | null = null;
let backEnVuelo = false;
let reponerHoja: string | null = null;
let cierrePendiente: string | null = null;
let pilaVista: { url: string; pila: string[] } | null = null;
let escribiendoPropio = false;
let replaceOriginal: History["replaceState"] | null = null;
const hojasActivas = new Set<string>();
const capasCerrandose = new Set<string>();
const oyentes = new Set<() => void>();
let escuchando = false;

function esEstadoObjeto(v: unknown): v is EstadoPila {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function extraerPila(estado: unknown): string[] {
  if (!esEstadoObjeto(estado)) return [];
  const raw = estado[CLAVE_PILA];
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === "string" && x.length > 0);
}

function estadoConPila(estado: unknown, pila: string[]): EstadoPila {
  const copia: EstadoPila = esEstadoObjeto(estado) ? { ...estado } : {};
  if (pila.length > 0) copia[CLAVE_PILA] = pila;
  else delete copia[CLAVE_PILA];
  return copia;
}

function resolverUrl(url: string | URL | null | undefined): string {
  if (url === undefined || url === null) return window.location.href;
  try {
    return new URL(String(url), window.location.href).href;
  } catch {
    return window.location.href;
  }
}

function llamarReplacePropio(estado: EstadoPila, url?: string): void {
  const fn = replaceOriginal ?? window.history.replaceState.bind(window.history);
  escribiendoPropio = true;
  try {
    fn(estado, "", url ?? window.location.href);
  } finally {
    escribiendoPropio = false;
  }
}

// Next.js 16 sobrescribe history.state en popstate con preserveCustomHistoryState = false;
// interceptamos solo esa escritura en la misma URL para conservar __vnPila en la entrada.
function instalarGuardaReplaceState() {
  if (replaceOriginal || typeof window === "undefined" || !window.history?.replaceState) return;
  const orig = window.history.replaceState.bind(window.history);
  replaceOriginal = orig;
  window.history.replaceState = function replaceStateConPila(
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) {
    if (!escribiendoPropio && pilaVista) {
      const destino = resolverUrl(url);
      if (destino === pilaVista.url) {
        if (esEstadoObjeto(data) && data.__NA === true && !(CLAVE_PILA in data)) {
          return orig({ ...data, [CLAVE_PILA]: pilaVista.pila }, unused, url);
        }
      } else {
        pilaVista = null;
      }
    }
    return orig(data, unused, url);
  };
}

/** Lee la pila de capas de la entrada actual (copia nueva, vacía si no hay marca). */
export function leerPila(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const directa = extraerPila(window.history.state);
    if (directa.length > 0) return directa;
    if (pilaVista && pilaVista.url === window.location.href) return [...pilaVista.pila];
    return [];
  } catch {
    return [];
  }
}

function cancelarBackPendiente() {
  if (backPendiente) {
    backPendiente.cancelado = true;
    backPendiente = null;
  }
}

function notificar() {
  for (const fn of [...oyentes]) fn();
}

function alPopState(e: PopStateEvent) {
  cancelarBackPendiente();
  const urlPop = window.location.href;
  // Fase de captura: corre antes de Next.js y e.state refleja exactamente la entrada destino.
  const pilaPop = extraerPila(e.state);
  pilaVista = pilaPop.length > 0 ? { url: urlPop, pila: pilaPop } : null;

  capasCerrandose.clear();
  if (backEnVuelo) {
    backEnVuelo = false;
    const pendienteCierre = cierrePendiente;
    cierrePendiente = null;
    if (pendienteCierre && pilaPop.includes(pendienteCierre)) {
      cerrarCapa(pendienteCierre);
      return;
    }
    const pendiente = reponerHoja;
    reponerHoja = null;
    if (pendiente && hojasActivas.has(pendiente)) {
      empujarCapa(pendiente);
      return;
    }
  }
  notificar();
}

function asegurarListener() {
  if (escuchando || typeof window === "undefined") return;
  instalarGuardaReplaceState();
  window.addEventListener("popstate", alPopState, true);
  escuchando = true;
}

/** Suscribe un componente a cambios de la pila por popstate. */
export function suscribirCapas(fn: () => void): () => void {
  asegurarListener();
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
}

/** Comprueba si la capa `id` está en la pila de la entrada actual. */
export function tieneCapa(id: string): boolean {
  return leerPila().includes(id);
}

/** Devuelve la capa más alta de la pila cuyo id empiece por `prefijo`, o null. */
export function buscarCapa(prefijo: string): string | null {
  const pila = leerPila();
  for (let i = pila.length - 1; i >= 0; i -= 1) {
    if (pila[i]!.startsWith(prefijo)) return pila[i]!;
  }
  return null;
}

/** Empuja `id` encima de la pila actual; idempotente si ya está en la cima. */
export function empujarCapa(id: string, url?: string): boolean {
  if (typeof window === "undefined" || !window.history?.pushState) return false;
  asegurarListener();
  cancelarBackPendiente();
  const actual = leerPila();
  if (actual.at(-1) === id) return false;
  const destino = url ?? window.location.href;
  const nueva = [...actual, id];
  try {
    window.history.pushState(estadoConPila(window.history.state, nueva), "", destino);
    pilaVista = null;
    return true;
  } catch {
    return false;
  }
}

/** Sustituye la cima de la pila por `id` (o la quita si es null) sin empujar otra entrada. */
export function reemplazarCima(id: string | null, url?: string): void {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  asegurarListener();
  cancelarBackPendiente();
  const actual = leerPila();
  const base = actual.length > 0 ? actual.slice(0, -1) : [];
  if (id !== null) base.push(id);
  const destino = url ?? window.location.href;
  try {
    llamarReplacePropio(estadoConPila(window.history.state, base), destino);
    pilaVista = null;
  } catch {
    // sin historial modificable
  }
}

/** Abre una hoja: si ya hay otra hoja en la cima, la sustituye para no dejar entradas huérfanas. */
export function abrirHoja(id: string): void {
  if (typeof window === "undefined") return;
  asegurarListener();
  capasCerrandose.delete(id);
  hojasActivas.add(id);
  if (backEnVuelo) {
    reponerHoja = id;
    return;
  }
  const cima = leerPila().at(-1);
  if (cima && cima.startsWith(PREFIJO_HOJA)) {
    reemplazarCima(id);
  } else {
    empujarCapa(id);
  }
}

/** Empuja `id` o sustituye la hoja que esté en la cima (p. ej. crear cartera desde una hoja). */
export function abrirCapaOSustituirHoja(id: string, url?: string): void {
  const cima = leerPila().at(-1);
  if (cima && cima.startsWith(PREFIJO_HOJA)) {
    reemplazarCima(id, url);
  } else {
    empujarCapa(id, url);
  }
}

/** Cierra `id` si está en la pila actual. Devuelve true si retrocede o encola tras un back en vuelo. */
export function cerrarCapa(id: string): boolean {
  hojasActivas.delete(id);
  if (typeof window === "undefined" || !window.history?.back) return false;
  const actual = leerPila();
  const idx = actual.lastIndexOf(id);
  if (idx < 0) return false;
  cancelarBackPendiente();
  if (backEnVuelo) {
    cierrePendiente = id;
    return true;
  }
  pilaVista = null;
  const pasos = actual.length - idx;
  for (let i = idx; i < actual.length; i += 1) {
    const capa = actual[i]!;
    hojasActivas.delete(capa);
    capasCerrandose.add(capa);
  }
  backEnVuelo = true;
  reponerHoja = null;
  cierrePendiente = null;
  if (pasos === 1) window.history.back();
  else window.history.go(-pasos);
  return true;
}

/** Cierra la capa más alta cuyo id empiece por `prefijo`. Devuelve true si retrocedió. */
export function cerrarCapaPrefijo(prefijo: string): boolean {
  const id = buscarCapa(prefijo);
  return id ? cerrarCapa(id) : false;
}

/**
 * Cierra una hoja al desmontar o pasar a cerrada.
 * Difiere un microtarea para que un relevo en el mismo commit (otra hoja o destino creado)
 * sustituya la entrada sin que un history.back() en cola cierre la pantalla nueva.
 */
export function cerrarHojaDiferida(id: string): void {
  hojasActivas.delete(id);
  if (capasCerrandose.has(id)) return;
  if (typeof window === "undefined" || !window.history?.back) return;
  if (leerPila().at(-1) !== id) return;
  const token = { id, url: window.location.href, cancelado: false };
  backPendiente = token;
  queueMicrotask(() => {
    if (token.cancelado || capasCerrandose.has(token.id)) return;
    if (backPendiente === token) backPendiente = null;
    if (window.location.href !== token.url) return;
    if (leerPila().at(-1) !== token.id) return;
    backEnVuelo = true;
    reponerHoja = null;
    pilaVista = null;
    window.history.back();
  });
}

/** Sube al principio; si hay una hoja cerrándose, repite tras su retroceso. */
export function subirAlPrincipio(): void {
  const subir = () => window.scrollTo({ top: 0, behavior: "instant" });
  subir();
  // Al retroceder, el navegador recupera la altura que tenía la página al abrir la hoja.
  if (buscarCapa(PREFIJO_HOJA)) {
    window.addEventListener("popstate", () => requestAnimationFrame(subir), { once: true });
  }
}

/** Quita la hoja en la cima para que una navegación con replace ocupe su lugar sin duplicar. */
export function prepararNavegacionDesdeHoja(id?: string): void {
  if (id) hojasActivas.delete(id);
  const cima = leerPila().at(-1);
  if (!cima || !cima.startsWith(PREFIJO_HOJA)) return;
  if (id && cima !== id) return;
  hojasActivas.delete(cima);
  reemplazarCima(null);
}

/** Navega desde una acción que puede estar en una hoja: la ruta ocupa la entrada de la hoja,
 * porque el retroceso con que se cierra anularía un push. */
export function navegarDesdeAccion(
  router: { push: (ruta: string) => void; replace: (ruta: string) => void }, ruta: string,
): void {
  if (!leerPila().at(-1)?.startsWith(PREFIJO_HOJA)) {
    router.push(ruta);
    return;
  }
  prepararNavegacionDesdeHoja();
  router.replace(ruta);
}

/**
 * Si tras recarga o adelante quedó arriba una hoja que no está abierta en memoria,
 * retrocede a su entrada padre (o limpia la pila si no hay entrada previa).
 */
export function limpiarHojasHuerfanas(): void {
  if (typeof window === "undefined") return;
  const actual = leerPila();
  const cima = actual.at(-1);
  if (!cima || !cima.startsWith(PREFIJO_HOJA) || hojasActivas.has(cima)) return;
  if (window.history.length > 1 && window.history.back) {
    pilaVista = null;
    window.history.back();
  } else {
    const sinHojas = actual.filter((x) => !x.startsWith(PREFIJO_HOJA));
    try {
      llamarReplacePropio(estadoConPila(window.history.state, sinHojas));
      pilaVista = sinHojas.length > 0 ? { url: window.location.href, pila: sinHojas } : null;
    } catch {
      // sin historial modificable
    }
  }
}

/** Reinicia el estado interno (solo para pruebas). */
export function reiniciarCapasParaTest(): void {
  if (typeof window !== "undefined") {
    if (escuchando) window.removeEventListener("popstate", alPopState, true);
    if (replaceOriginal) {
      window.history.replaceState = replaceOriginal;
      replaceOriginal = null;
    }
  }
  cancelarBackPendiente();
  backEnVuelo = false;
  reponerHoja = null;
  cierrePendiente = null;
  pilaVista = null;
  escribiendoPropio = false;
  hojasActivas.clear();
  capasCerrandose.clear();
  oyentes.clear();
  escuchando = false;
}
