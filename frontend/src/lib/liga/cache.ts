"use client";

// Caché mínima de módulo (patrón stale-while-revalidate), pensada para las pantallas de `(liga)`:
// al volver a una pestaña ya vista se pinta al instante con el último dato bueno mientras se
// revalida en segundo plano, en vez de mostrar un esqueleto otra vez. Sin dependencia nueva:
// un `Map` compartido entre componentes + un hook mínimo con `useSyncExternalStore`.
//
// No es un caché HTTP: vive en memoria de la pestaña del navegador, se vacía al recargar.
// Cada clave tiene una ventana de frescura (60 a 300 s según el dato); vencida se revalida y
// la invalidación explícita tras una escritura manda siempre, aunque la ventana no haya vencido.

import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

type Entrada<T> = { datos: T; en: number };

// Los datos que casi no cambian en el día aguantan 5 minutos; el resto, 1 minuto.
function frescuraPorDefecto(clave: string): number {
  if (clave.startsWith("catalogo") || clave.startsWith("avisos") || clave.startsWith("preview")
    || clave.startsWith("mercado-ampliado")) return 300_000;
  return 60_000;
}

/** Ventana de frescura de una clave: manda la explícita, luego el intervalo declarado y al final la de su naturaleza. */
export function vigenciaMs(clave: string, explicita = 0, intervalo = 0): number {
  if (explicita > 0) return explicita;
  if (intervalo > 0) return intervalo;
  return frescuraPorDefecto(clave);
}

/** ¿El dato de `clave` ya no es fresco (o no hay dato)? */
export function estaVencida(clave: string, explicita = 0, intervalo = 0, ahora = Date.now()): boolean {
  const entrada = cache.get(clave);
  if (!entrada) return true;
  return ahora - entrada.en >= vigenciaMs(clave, explicita, intervalo);
}

/** Día en curso en Nueva York, donde cierra el mercado y cambia la foto. */
export function diaNuevaYork(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(ahora);
}

/** Clave compartida de «hoy elegiría»: la foto solo cambia al cierre, así que lleva el día. */
export function clavePreviewHoy(idEstrategia: string, idReceta: string | number, ahora: Date = new Date()): string {
  return `preview-hoy:${idEstrategia}:${idReceta}:${diaNuevaYork(ahora)}`;
}

type Lector<T> = (senal: AbortSignal) => Promise<T>;

type Vuelo = { promesa: Promise<unknown>; controlador: AbortController };

const cache = new Map<string, Entrada<unknown>>();
const enVuelo = new Map<string, Vuelo>();
// Quién espera cada clave ahora: si baja a cero con una petición en vuelo, esa petición se aborta.
const esperando = new Map<string, number>();
const versiones = new Map<string, number>();
const revalidadores = new Map<string, Set<() => void>>();
const suscriptores = new Map<string, Set<() => void>>();
// Claves cuya última petición falló y no tienen dato: es un fallo, no un dato, así que no se
// guarda como si lo fuera; la siguiente lectura o «reintentar» vuelve a pedir.
const fallidas = new Set<string>();

/** ¿La última petición de `clave` falló (y no hay dato guardado)? */
export function haFallado(clave: string): boolean {
  return fallidas.has(clave);
}

function notificar(clave: string): void {
  suscriptores.get(clave)?.forEach((fn) => fn());
}

function suscribir(clave: string, fn: () => void): () => void {
  let set = suscriptores.get(clave);
  if (!set) {
    set = new Set();
    suscriptores.set(clave, set);
  }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0) suscriptores.delete(clave);
  };
}

/** Descarte programado de un vuelo sin nadie: cambiar de pantalla y volver enseguida no debe repetir la petición. */
const descartes = new Map<string, ReturnType<typeof setTimeout>>();
const GRACIA_DESCARTE_MS = 1500;

function cancelarDescarte(clave: string): void {
  const temporizador = descartes.get(clave);
  if (temporizador !== undefined) {
    clearTimeout(temporizador);
    descartes.delete(clave);
  }
}

function tomar(clave: string): void {
  cancelarDescarte(clave);
  esperando.set(clave, (esperando.get(clave) ?? 0) + 1);
}

/** Baja el contador de la clave y devuelve los que quedan (sin tocar ninguna petición). */
function decrementar(clave: string): number {
  const restantes = (esperando.get(clave) ?? 1) - 1;
  if (restantes > 0) {
    esperando.set(clave, restantes);
    return restantes;
  }
  esperando.delete(clave);
  return 0;
}

/** Suelta a un suscriptor; si era el último y queda una petición en vuelo, la aborta tras una gracia sin marcar fallo. */
function soltar(clave: string): void {
  if (decrementar(clave) === 0 && enVuelo.has(clave)) {
    cancelarDescarte(clave);
    descartes.set(clave, setTimeout(() => {
      descartes.delete(clave);
      if ((esperando.get(clave) ?? 0) === 0) descartarVuelo(clave);
    }, GRACIA_DESCARTE_MS));
  }
}

/** Olvida la petición en vuelo; solo la aborta si nadie la espera: invalidar nunca rechaza a un suscriptor.
 *  La versión ya impide que su resultado se guarde, también al cambiar de cuenta. */
function descartarVuelo(clave: string): void {
  cancelarDescarte(clave);
  const vuelo = enVuelo.get(clave);
  if (!vuelo) return;
  enVuelo.delete(clave);
  if ((esperando.get(clave) ?? 0) === 0) vuelo.controlador.abort();
}

function pedir<T>(clave: string, fetcher: Lector<T>): Promise<T> {
  const existente = enVuelo.get(clave);
  if (existente) return existente.promesa as Promise<T>;
  const version = versiones.get(clave) ?? 0;
  const controlador = new AbortController();
  const vuelo: Vuelo = { promesa: Promise.resolve() as Promise<unknown>, controlador };
  const p = Promise.resolve().then(() => fetcher(controlador.signal))
    .then((datos) => {
      if (enVuelo.get(clave) === vuelo) cancelarDescarte(clave);
      if ((versiones.get(clave) ?? 0) !== version) return datos;
      if (enVuelo.get(clave) !== vuelo) return datos;
      cache.set(clave, { datos, en: Date.now() });
      fallidas.delete(clave);
      enVuelo.delete(clave);
      notificar(clave);
      return datos;
    })
    .catch((err) => {
      if (enVuelo.get(clave) === vuelo) cancelarDescarte(clave);
      if ((versiones.get(clave) ?? 0) !== version) throw err;
      if (enVuelo.get(clave) === vuelo) enVuelo.delete(clave);
      // Sin nadie esperando (en la gracia tras marcharse) un fallo no se registra: nadie vio ese error.
      if (controlador.signal.aborted || (esperando.get(clave) ?? 0) === 0) throw err;
      fallidas.add(clave);
      notificar(clave);
      throw err;
    });
  vuelo.promesa = p;
  enVuelo.set(clave, vuelo);
  return p;
}

/** Deja el dato de `clave` puesto a mano (p. ej. tras una acción, con lo que ya devolvió la API),
 *  sin ir a la red. Avisa a quien esté leyendo esa clave ahora mismo. */
export function fijar<T>(clave: string, datos: T): void {
  versiones.set(clave, (versiones.get(clave) ?? 0) + 1);
  descartarVuelo(clave);
  cache.set(clave, { datos, en: Date.now() });
  fallidas.delete(clave);
  notificar(clave);
}

/** Igual que `fijar`, pero a partir del valor anterior (o `undefined` si no hay caché todavía).
 *  Devuelve el valor anterior, para poder deshacer el cambio si la llamada real falla. */
export function mutar<T>(clave: string, actualizador: (anterior: T | undefined) => T): T | undefined {
  const anterior = (cache.get(clave) as Entrada<T> | undefined)?.datos;
  fijar(clave, actualizador(anterior));
  return anterior;
}

/** Borra una o varias claves (fuerza a pedirlas de nuevo la próxima vez que se lean). Úsalo tras
 *  una acción que cambie datos que otras pantallas puedan tener cacheados (p. ej. créditos tras
 *  gastar alguno, o `yo` tras cambiar de alias). */
export function invalidar(...claves: string[]): void {
  for (const c of claves) {
    versiones.set(c, (versiones.get(c) ?? 0) + 1);
    descartarVuelo(c);
    cache.delete(c);
    fallidas.delete(c);
    notificar(c);
    revalidadores.get(c)?.forEach((fn) => fn());
  }
}

export function refrescarPresentacion(): void {
  versiones.set("catalogo", (versiones.get("catalogo") ?? 0) + 1);
  descartarVuelo("catalogo");
  revalidadores.get("catalogo")?.forEach((fetch) => fetch());
}

export function limpiarPrivado(): void {
  const claves = new Set([...cache.keys(), ...enVuelo.keys(), ...suscriptores.keys(), ...fallidas]);
  for (const clave of claves) {
    if (["yo", "creditos", "avisos", "avisos-estado", "oauth-grants", "mcp-permisos", "mis-estrategias", "mis-ligas", "seguimiento", "premio-yo", "ventana", "portada"].includes(clave)
      || /^(ficha:|liga:|lecturas:|seguimiento:|preview-hoy:|borrador:|estrategia:|clasificacion:|jornada:)/.test(clave)) {
      versiones.set(clave, (versiones.get(clave) ?? 0) + 1);
      descartarVuelo(clave);
      cache.delete(clave);
      fallidas.delete(clave);
      notificar(clave);
      setTimeout(() => revalidadores.get(clave)?.forEach((fn) => fn()), 0);
    }
  }
}

/** Empieza a pedir `clave` si todavía no está en caché ni en vuelo, sin esperar el resultado:
 *  cuenta como suscriptor hasta que llega, para que otro que se marche no la aborte. */
export function precargar<T>(clave: string | null, fetcher: Lector<T>): void {
  if (!clave || enVuelo.has(clave)) return;
  if (cache.has(clave) && !estaVencida(clave)) return;
  tomar(clave);
  pedir(clave, fetcher).then(
    () => decrementar(clave),
    () => decrementar(clave),
  );
}

/** Como `pedir`, pero para una lectura suelta fuera de un componente (p. ej. dentro de un
 *  `useEffect` que ya hace más cosas después): si el dato es fresco, se devuelve al instante
 *  sin ir a la red; si venció o no hay, se pide una vez y se guarda para quien venga después. */
export async function obtener<T>(clave: string, fetcher: Lector<T>, frescuraMs = 0): Promise<T> {
  const existente = cache.get(clave) as Entrada<T> | undefined;
  if (existente && !estaVencida(clave, frescuraMs)) return existente.datos;
  tomar(clave);
  try {
    return await pedir(clave, fetcher);
  } finally {
    soltar(clave);
  }
}

/** Lee `clave` solo de la caché, sin pedir nada nunca: `undefined` si aún no hay dato.
 *  Para quien enseña lo que otra pantalla ya cargó y no debe provocar lecturas nuevas. */
export function useCacheLectura<T>(clave: string | null): T | undefined {
  const suscribirClave = useCallback(
    (fn: () => void) => (clave ? suscribir(clave, fn) : () => {}),
    [clave],
  );
  const leer = useCallback(
    () => (clave ? (cache.get(clave) as Entrada<T> | undefined)?.datos : undefined),
    [clave],
  );
  return useSyncExternalStore(suscribirClave, leer, leer);
}

/** Lee `clave` con caché de módulo: si el dato es fresco, se devuelve al instante (sin `cargando`)
 *  y no se pide nada; vencido, se revalida en segundo plano. Sin dato, `datos` es `undefined`
 *  hasta la primera respuesta. `clave === null` desactiva la lectura sin tocar la caché. */
export function useCache<T>(
  clave: string | null,
  fetcher: Lector<T>,
  intervalo = 0,
  frescuraMs = 0,
): { datos: T | undefined; cargando: boolean; fallo: boolean; refrescar: () => void } {
  const fetcherRef = useRef(fetcher);
  useLayoutEffect(() => { fetcherRef.current = fetcher; });

  const suscribirClave = useCallback(
    (fn: () => void) => (clave ? suscribir(clave, fn) : () => {}),
    [clave],
  );
  const leer = useCallback(
    () => (clave ? (cache.get(clave) as Entrada<T> | undefined)?.datos : undefined),
    [clave],
  );
  const datos = useSyncExternalStore(suscribirClave, leer, leer);
  const leerFallo = useCallback(() => (clave ? fallidas.has(clave) : false), [clave]);
  const fallo = useSyncExternalStore(suscribirClave, leerFallo, leerFallo) && datos === undefined;

  useEffect(() => {
    if (!clave) return;
    tomar(clave);
    // `revalidar` es la fuerza bruta de `invalidar`; montar y enfocar solo piden si venció.
    const revalidar = () => pedir(clave, fetcherRef.current).catch(() => {});
    const siVencida = () => {
      if (estaVencida(clave, frescuraMs, intervalo)) void revalidar();
    };
    const visible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) siVencida();
    };
    let lista = revalidadores.get(clave);
    if (!lista) { lista = new Set(); revalidadores.set(clave, lista); }
    lista.add(revalidar);
    siVencida();
    window.addEventListener("focus", visible);
    window.addEventListener("online", visible);
    window.addEventListener("pageshow", visible);
    document.addEventListener("visibilitychange", visible);
    const timer = intervalo > 0 ? window.setInterval(visible, intervalo) : null;
    return () => {
      lista!.delete(revalidar);
      if (!lista!.size) revalidadores.delete(clave);
      window.removeEventListener("focus", visible);
      window.removeEventListener("online", visible);
      window.removeEventListener("pageshow", visible);
      document.removeEventListener("visibilitychange", visible);
      if (timer !== null) window.clearInterval(timer);
      soltar(clave);
    };
  }, [clave, intervalo, frescuraMs]);

  const refrescar = useCallback(() => {
    if (clave) pedir(clave, fetcherRef.current).catch(() => {});
  }, [clave]);

  return { datos, cargando: !!clave && datos === undefined && !fallo, fallo, refrescar };
}
