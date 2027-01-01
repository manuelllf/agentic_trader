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

/** Promesa ya lanzada por el script inline de arranque para una precarga (`yo`, `avisos-lista`,
 *  `preview:<id>`), si la hay. El fetcher la reutiliza para no repetir la misma petición. */
export function promesaPrecarga<T>(clave: string): Promise<T> | undefined {
  if (typeof window === "undefined") return undefined;
  const precargas = (window as { __vennettPrecargas?: Record<string, Promise<unknown>> }).__vennettPrecargas;
  return precargas?.[clave] as Promise<T> | undefined;
}

/** Promesa de «hoy elegiría» ya lanzada por el script inline de arranque, si la hay. */
export function promesaPreviewArranque<T>(idEstrategia: string): Promise<T> | undefined {
  return promesaPrecarga<T>(`preview:${idEstrategia}`);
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

/** Espera opcional antes de la primera petición de una pantalla: la siembra de pantalla única. */
let siembraPendiente: Promise<void> | null = null;

export function registrarSiembraPendiente(promesa: Promise<void>): void {
  siembraPendiente = promesa;
}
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

let calientePublicoListo = false;

function asegurarCalientePublico(): void {
  if (calientePublicoListo || typeof window === "undefined") return;
  calientePublicoListo = true;
  restaurarCalientePublico();
}

function suscribir(clave: string, fn: () => void): () => void {
  asegurarCalientePublico();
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
      guardarClaveEnCaliente(clave, datos);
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
  guardarClaveEnCaliente(clave, datos);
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
    quitarDeCaliente(c);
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
      || /^(ficha:|liga:|lecturas:|seguimiento:|preview-hoy:|preview-estudio:|edicion:|borrador:|estrategia:|clasificacion:|jornada:|semilla:ficha:)/.test(clave)) {
      versiones.set(clave, (versiones.get(clave) ?? 0) + 1);
      descartarVuelo(clave);
      cache.delete(clave);
      fallidas.delete(clave);
      notificar(clave);
      setTimeout(() => revalidadores.get(clave)?.forEach((fn) => fn()), 0);
    }
  }
  purgarPrivadoDeCaliente();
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
  asegurarCalientePublico();
  const existente = cache.get(clave) as Entrada<T> | undefined;
  if (existente && !estaVencida(clave, frescuraMs)) return existente.datos;
  tomar(clave);
  try {
    return await pedir(clave, fetcher);
  } finally {
    soltar(clave);
  }
}

/** Dato de `clave` si sigue fresco, sin pedir nada. */
export function leerFresco<T>(clave: string, frescuraMs = 0): T | undefined {
  asegurarCalientePublico();
  return estaVencida(clave, frescuraMs) ? undefined : (cache.get(clave) as Entrada<T>).datos;
}

// La foto del servidor es la caché de módulo, vacía al servir: coincide con el HTML.
// Lo restaurado en caliente entra al suscribir, ya pasada la hidratación, sin aviso ni salto.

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
    let vivo = true;
    // `revalidar` es la fuerza bruta de `invalidar`; montar y enfocar solo piden si venció.
    const revalidar = () => pedir(clave, fetcherRef.current).catch(() => {});
    const siVencida = () => {
      if (!estaVencida(clave, frescuraMs, intervalo)) return;
      if (!siembraPendiente) { void revalidar(); return; }
      void siembraPendiente.then(() => {
        if (vivo && estaVencida(clave, frescuraMs, intervalo)) void revalidar();
      });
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
      vivo = false;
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

// Arranque en caliente: lo último bueno se guarda en el navegador para pintar al instante
// en la siguiente visita mientras se revalida detrás. Cada entrada lleva su dueño: lo pedido con
// sesión (o mientras se resolvía) es de ese usuario y no vuelve para un visitante, y viceversa.
// Se restaura hasta 24 h con su marca original; la vigencia de cada clave manda al revalidar.
export const CLAVE_CALIENTE = "vennett.caliente:v1";
const MAX_CALIENTE = 400_000;
const VERSION_CALIENTE = 2;
const MAX_EDAD_CALIENTE_MS = 24 * 3_600_000;
const DUENO_PENDIENTE = "__pendiente__";

type EntradaCaliente = { en: number; dueno: string | null; datos: unknown };
type TumbaCaliente = { en: number; dueno: string | null };
type SobreCaliente = {
  v: number;
  tumba: TumbaCaliente | null;
  bajas: Record<string, number>;
  entradas: Record<string, EntradaCaliente>;
};

let sobreCaliente: SobreCaliente | null = null;
// Sin resolver: lo guardado se marca pendiente y se adopta o se purga al resolver la sesión.
let duenoSesion: string | null | undefined = undefined;
let temporizadorCaliente: ReturnType<typeof setTimeout> | null = null;

function esPublicaCaliente(clave: string): boolean {
  return clave === "portada" || clave === "clasificacion:" || clave === "jornadas-recientes"
    || clave === "catalogo-ampliado" || clave.startsWith("jornada:");
}

function esPrivadaCaliente(clave: string): boolean {
  if (clave.startsWith("seguimiento:empresa-")) return false;
  if (clave === "yo" || clave === "mis-estrategias" || clave === "seguimiento"
    || clave === "mis-ligas") return true;
  return /^(seguimiento:|ficha:|liga:|preview-hoy:|estrategia:|clasificacion:.+)/.test(clave);
}

/** Ventana y borrador nunca se guardan: habilitan acciones y no se actúa sobre ellos restaurados. */
function familiaCaliente(clave: string): "publica" | "privada" | null {
  if (clave === "ventana" || clave.startsWith("borrador:") || clave.startsWith("seguimiento:empresa-")) return null;
  if (esPublicaCaliente(clave)) return "publica";
  if (esPrivadaCaliente(clave)) return "privada";
  return null;
}

// Reloj monótono de la caché en disco: ningún guardado y ningún borrado comparten marca.
let ultimoEnCaliente = 0;
function ahoraCaliente(): number {
  ultimoEnCaliente = Math.max(Date.now(), ultimoEnCaliente + 1);
  return ultimoEnCaliente;
}

function tumbaAlcanza(tumba: TumbaCaliente, entrada: EntradaCaliente): boolean {
  if (entrada.en > tumba.en) return false;
  return tumba.dueno === null ? entrada.dueno !== null : entrada.dueno === tumba.dueno;
}

function tumbaMasReciente(a: TumbaCaliente | null, b: TumbaCaliente | null): TumbaCaliente | null {
  if (!a) return b;
  if (!b) return a;
  return a.en >= b.en ? a : b;
}

/** Las claves con día (la previa de hoy) no vuelven de otro día de Nueva York. */
function claveDeOtroDia(clave: string): boolean {
  const m = clave.match(/\d{4}-\d{2}-\d{2}/);
  return !!m && m[0] !== diaNuevaYork();
}

function sobreVacio(): SobreCaliente {
  return { v: VERSION_CALIENTE, tumba: null, bajas: {}, entradas: {} };
}

function leerSobreDisco(): SobreCaliente {
  const vacio = sobreVacio();
  if (typeof window === "undefined") return vacio;
  try {
    const bruto = window.localStorage.getItem(CLAVE_CALIENTE);
    if (!bruto) return vacio;
    const leido = JSON.parse(bruto) as SobreCaliente;
    if (leido && leido.v === VERSION_CALIENTE && leido.entradas && typeof leido.entradas === "object") {
      return {
        v: VERSION_CALIENTE, tumba: leido.tumba ?? null,
        bajas: leido.bajas ?? {}, entradas: leido.entradas,
      };
    }
  } catch {
    // Sin almacenamiento legible se empieza de cero.
  }
  return vacio;
}

function recargarSobre(): SobreCaliente {
  sobreCaliente = leerSobreDisco();
  return sobreCaliente;
}

function leerSobre(): SobreCaliente {
  return sobreCaliente ?? recargarSobre();
}

/** Vuelca el sobre al navegador fusionando con lo que haya en disco: el borrado de otra
 *  pestaña (su marca) siempre gana a una copia vieja de esta. Recorta por tamaño y edad. */
export function guardarCalienteAhora(): void {
  if (typeof window === "undefined") return;
  if (temporizadorCaliente) { clearTimeout(temporizadorCaliente); temporizadorCaliente = null; }
  const disco = leerSobreDisco();
  const memoria = sobreCaliente ?? disco;
  let tumba = tumbaMasReciente(disco.tumba, memoria.tumba);
  if (tumba && Date.now() - tumba.en >= MAX_EDAD_CALIENTE_MS) tumba = null;
  const bajas: Record<string, number> = { ...disco.bajas };
  for (const [c, en] of Object.entries(memoria.bajas)) {
    if (en > (bajas[c] ?? 0)) bajas[c] = en;
  }
  for (const c of Object.keys(bajas)) {
    if (Date.now() - bajas[c]! >= MAX_EDAD_CALIENTE_MS) delete bajas[c];
  }
  const entradas: Record<string, EntradaCaliente> = {};
  for (const c of new Set([...Object.keys(disco.entradas), ...Object.keys(memoria.entradas)])) {
    const a = disco.entradas[c];
    const b = memoria.entradas[c];
    const elegida = a && b ? (b.en >= a.en ? b : a) : (a ?? b)!;
    if (bajas[c] !== undefined && elegida.en <= bajas[c]) continue;
    if (tumba && tumbaAlcanza(tumba, elegida)) continue;
    if (Date.now() - elegida.en >= MAX_EDAD_CALIENTE_MS) continue;
    entradas[c] = elegida;
  }
  const fusion: SobreCaliente = { v: VERSION_CALIENTE, tumba, bajas, entradas };
  sobreCaliente = fusion;
  try {
    let texto = JSON.stringify(fusion);
    while (texto.length > MAX_CALIENTE) {
      const claves = Object.keys(fusion.entradas);
      if (!claves.length) break;
      let victima = claves[0]!;
      for (const c of claves) {
        const cEsFicha = c.startsWith("ficha:");
        const vEsFicha = victima.startsWith("ficha:");
        if ((cEsFicha && !vEsFicha) || (cEsFicha === vEsFicha && fusion.entradas[c]!.en < fusion.entradas[victima]!.en)) {
          victima = c;
        }
      }
      delete fusion.entradas[victima];
      texto = JSON.stringify(fusion);
    }
    window.localStorage.setItem(CLAVE_CALIENTE, texto);
  } catch {
    // Cuota llena o sin permiso: lo en caliente es un extra, nunca un fallo visible.
    try { window.localStorage.removeItem(CLAVE_CALIENTE); } catch { /* nada que guardar */ }
    sobreCaliente = { v: VERSION_CALIENTE, tumba: fusion.tumba, bajas: fusion.bajas, entradas: {} };
  }
}

function programarGuardado(): void {
  if (typeof window === "undefined") return;
  if (temporizadorCaliente) clearTimeout(temporizadorCaliente);
  temporizadorCaliente = setTimeout(() => { temporizadorCaliente = null; guardarCalienteAhora(); }, 250);
}

function guardarClaveEnCaliente(clave: string, datos: unknown): void {
  if (typeof window === "undefined" || typeof datos === "string" || datos === undefined) return;
  const familia = familiaCaliente(clave);
  if (!familia) return;
  let dueno: string | null;
  if (familia === "privada") {
    if (!duenoSesion) return;
    dueno = duenoSesion;
  } else {
    dueno = duenoSesion === undefined ? DUENO_PENDIENTE : duenoSesion;
  }
  const sobre = leerSobre();
  sobre.entradas[clave] = { en: ahoraCaliente(), dueno, datos };
  delete sobre.bajas[clave];
  programarGuardado();
}

function quitarDeCaliente(clave: string): void {
  if (typeof window === "undefined") return;
  const sobre = leerSobre();
  sobre.bajas[clave] = ahoraCaliente();
  if (clave in sobre.entradas) delete sobre.entradas[clave];
  programarGuardado();
}

/** Marca de borrado de todo lo de sesión: sobrevive al volcado de otra pestaña vieja.
 *  Se vuelca al momento: salir no puede dejar lo de sesión en disco ni un instante. */
function purgarSesionDeCaliente(): void {
  if (typeof window === "undefined") return;
  const sobre = leerSobre();
  sobre.tumba = { en: ahoraCaliente(), dueno: null };
  for (const [c, e] of Object.entries(sobre.entradas)) {
    if (e.dueno !== null) delete sobre.entradas[c];
  }
  guardarCalienteAhora();
}

function purgarPrivadoDeCaliente(): void {
  // Sin sesión resuelta aún no hay nada que purgar: lo restaurado al resolver
  // no debe quedar cubierto por una marca puesta antes de saber quién entra.
  if (duenoSesion === undefined) return;
  duenoSesion = undefined;
  purgarSesionDeCaliente();
}

function restaurarEntradas(permitida: (entrada: EntradaCaliente) => boolean): boolean {
  const sobre = leerSobre();
  let hay = false;
  let cambio = false;
  for (const [clave, entrada] of Object.entries(sobre.entradas)) {
    if (!familiaCaliente(clave) || typeof entrada?.en !== "number" || !permitida(entrada)) continue;
    const baja = sobre.bajas[clave];
    if (Date.now() - entrada.en >= MAX_EDAD_CALIENTE_MS || claveDeOtroDia(clave)
      || (baja !== undefined && entrada.en <= baja)
      || (sobre.tumba && tumbaAlcanza(sobre.tumba, entrada))) {
      delete sobre.entradas[clave];
      sobre.bajas[clave] = ahoraCaliente();
      cambio = true;
      continue;
    }
    cache.set(clave, { datos: entrada.datos, en: entrada.en });
    fallidas.delete(clave);
    notificar(clave);
    hay = true;
  }
  if (hay || cambio) programarGuardado();
  return hay;
}

/** Restaura solo lo guardado como visitante; en el servidor no hace nada. */
export function restaurarCalientePublico(): boolean {
  if (typeof window === "undefined") return false;
  recargarSobre();
  return restaurarEntradas((e) => e.dueno === null);
}

/** Dice quién pide desde ahora: con sesión manda su uid; sin resolver, lo guardado queda pendiente. */
export function fijarSesionCaliente(uid: string | null, resuelta: boolean): void {
  if (!resuelta) { duenoSesion = undefined; return; }
  if (uid) {
    duenoSesion = uid;
    if (typeof window === "undefined") return;
    const sobre = leerSobre();
    let cambio = false;
    for (const e of Object.values(sobre.entradas)) {
      if (e.dueno === DUENO_PENDIENTE) { e.dueno = uid; cambio = true; }
    }
    if (cambio) programarGuardado();
  } else {
    duenoSesion = null;
    purgarSesionDeCaliente();
  }
}

/** Restaura lo de este usuario; lo de otro se purga (con marca) antes de seguir. */
export function restaurarCalientePrivado(uid: string): boolean {
  if (typeof window === "undefined" || !uid) return false;
  duenoSesion = uid;
  const sobre = recargarSobre();
  let duenoExpulsado: string | null = null;
  for (const [c, e] of Object.entries(sobre.entradas)) {
    if (e.dueno === DUENO_PENDIENTE) e.dueno = uid;
    else if (e.dueno !== null && e.dueno !== uid) {
      duenoExpulsado = e.dueno;
      delete sobre.entradas[c];
    }
  }
  if (duenoExpulsado) {
    sobre.tumba = tumbaMasReciente(sobre.tumba, { en: ahoraCaliente(), dueno: duenoExpulsado });
  }
  const hay = restaurarEntradas((e) => e.dueno === uid);
  guardarCalienteAhora();
  return hay;
}

/** Borra del almacenamiento todo lo obtenido con sesión: al salir, cambiar o borrar la cuenta. */
export function borrarCalientePrivado(): void {
  duenoSesion = null;
  purgarSesionDeCaliente();
  guardarCalienteAhora();
}

/** Otra pestaña escribió: lo que su marca cubre sale también de esta memoria. */
function alRecibirStorage(evento: StorageEvent): void {
  if (evento.key !== CLAVE_CALIENTE || typeof window === "undefined") return;
  const antes = leerSobre();
  const disco = recargarSobre();
  if (!disco.tumba) return;
  for (const [clave, entrada] of Object.entries(antes.entradas)) {
    if (tumbaAlcanza(disco.tumba, entrada) && cache.has(clave)) {
      cache.delete(clave);
      notificar(clave);
    }
  }
  programarGuardado();
}

if (typeof window !== "undefined") {
  // Sin restaurar al cargar el módulo: entraría antes de hidratar y no coincidiría con el HTML.
  // La primera suscripción (ya hidratada) restaura lo de visitante en asegurarCalientePublico.
  window.addEventListener("pagehide", guardarCalienteAhora);
  window.addEventListener("storage", alRecibirStorage);
}
