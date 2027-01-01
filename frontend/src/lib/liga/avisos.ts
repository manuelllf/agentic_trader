import { quitarIdioma } from "@/i18n/rutas";
import { llamar } from "./api";
import { fijar, invalidar, obtener } from "./cache";

/** Dispositivos de la cuenta con avisos activados (sus endpoints) y cuántos se admiten. */
export type EstadoAvisos = { dispositivos: string[]; maximo: number; resumen_correo?: boolean };

export const probarAvisoCuenta = () =>
  llamar<{ dispositivos: number; ok: number; baja: number; error: number }>(
    "/liga/avisos/probar", { method: "POST" });

export const claveAvisos = () => llamar<{ key: string }>("/liga/avisos/clave");

/** Lectura compartida del estado: pantalla de avisos y hook de push leen la misma clave. */
export async function estadoAvisos(): Promise<EstadoAvisos | string> {
  try {
    return await obtener("avisos-estado", async () => {
      const r = await llamar<EstadoAvisos>("/liga/avisos");
      if (typeof r === "string") throw new Error(r);
      return r;
    });
  } catch (e) {
    return e instanceof Error ? e.message : "error";
  }
}

export async function cambiarResumenCorreo(activo: boolean) {
  const r = await llamar<{ resumen_correo: boolean }>("/liga/avisos/resumen",
    { method: "PATCH", body: JSON.stringify({ activo }) });
  // La respuesta no trae el estado entero: se invalida la lectura compartida.
  if (typeof r !== "string") invalidar("avisos-estado");
  return r;
}

export async function suscribirAvisos(sub: PushSubscriptionJSON): Promise<EstadoAvisos | string> {
  const r = await llamar<EstadoAvisos>("/liga/avisos/suscribir", { method: "POST", body: JSON.stringify(sub) });
  if (typeof r !== "string") fijar("avisos-estado", r);
  return r;
}

export async function bajaAvisos(endpoint: string): Promise<EstadoAvisos | string> {
  const r = await llamar<EstadoAvisos>("/liga/avisos/baja", { method: "POST", body: JSON.stringify({ endpoint }) });
  if (typeof r !== "string") fijar("avisos-estado", r);
  return r;
}

/** Avisos por correo de la cuenta; `correo` nulo es el de la propia cuenta. */
export const guardarAvisosCorreo = (activo: boolean, correo: string | null) =>
  llamar<{ activo: boolean; correo: string | null }>("/liga/yo/avisos-correo",
    { method: "PUT", body: JSON.stringify({ activo, correo }) });

/** ¿Este navegador puede recibir avisos? (En iPhone, solo con la app añadida a la pantalla de inicio.) */
export function avisosSoportados(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator
    && "PushManager" in window && "Notification" in window;
}

/** La clave pública VAPID en el formato que pide `pushManager.subscribe`. */
export function claveAServidor(clave: string): BufferSource {
  const relleno = "=".repeat((4 - (clave.length % 4)) % 4);
  const crudo = atob((clave + relleno).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(crudo, (c) => c.charCodeAt(0)) as BufferSource;
}

/** `serviceWorker.ready` no falla nunca, solo espera: con un límite, nadie se queda colgado. */
function registroAvisos(limiteMs: number): Promise<ServiceWorkerRegistration> {
  let temporizador: ReturnType<typeof setTimeout>;
  const limite = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error("sin service worker")), limiteMs);
  });
  return Promise.race([navigator.serviceWorker.ready, limite]).finally(() => clearTimeout(temporizador));
}

/** `null` si quedó activado; «bloqueado» si el navegador lo niega; «cancelado» si se cierra el
 *  permiso sin responder; «error» en cualquier otro caso. */
export async function activarAvisos(): Promise<"bloqueado" | "cancelado" | "error" | null> {
  try {
    const permiso = await Notification.requestPermission();
    if (permiso === "denied") return "bloqueado";
    if (permiso !== "granted") return "cancelado";
    const reg = await registroAvisos(10_000);
    const clave = await claveAvisos();
    if (typeof clave === "string") return "error";
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true, applicationServerKey: claveAServidor(clave.key),
    });
    const resultado = await suscribirAvisos(sub.toJSON());
    if (typeof resultado === "string") {
      // Sin suscripción a medias: el servidor no la guardó.
      try { await sub.unsubscribe(); } catch { /* El error de fondo ya se devuelve abajo. */ }
      return "error";
    }
    return null;
  } catch {
    return "error";
  }
}

export function marcarAvisosPreguntados() {
  try { localStorage.setItem("vennett.avisos.preguntado", "1"); } catch { /* El alta puede seguir sin almacenamiento. */ }
}

export function yaPreguntado(): boolean {
  try { return localStorage.getItem("vennett.avisos.preguntado") === "1"; } catch { return false; }
}

/** «Ahora no» en el alta: se vuelve a ofrecer una sola vez, al apuntar la primera estrategia. */
export function posponerAvisos() {
  try { localStorage.setItem("vennett.avisos.pospuesto", "1"); } catch { /* Se seguirá sin recordarlo. */ }
}

export function avisosPospuestos(): boolean {
  try { return localStorage.getItem("vennett.avisos.pospuesto") === "1"; } catch { return false; }
}

export function esIphoneFueraDeInicio(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  return /iPad|iPhone|iPod/i.test(navigator.userAgent)
    && (navigator as Navigator & { standalone?: boolean }).standalone !== true
    && !window.matchMedia?.("(display-mode: standalone)").matches;
}

type ContextoAvisosAlta = {
  origen: "confirmar" | "resto" | "estrategia";
  destino: string;
  soportado: boolean;
  iphoneFuera: boolean;
  permiso: NotificationPermission | "no-disponible";
  preguntado: boolean;
  pospuesto: boolean;
  suscrito: boolean;
};

/** «avisos»: pide el permiso y el correo; «ios» y «correo»: solo el correo, porque este navegador
 *  no puede o no quiere recibir avisos en el dispositivo. */
export type PantallaAvisos = "avisos" | "ios" | "correo";

export function pantallaAvisosAlta(c: ContextoAvisosAlta): PantallaAvisos | null {
  if (c.origen === "confirmar" && quitarIdioma(c.destino) !== "/liga") return null;
  if (c.preguntado || c.suscrito) return null;
  // Tras la primera estrategia se ofrece una vez aunque no se pospusiera; en el alta, quien pospuso espera a ese momento.
  if (c.origen !== "estrategia" && c.pospuesto) return null;
  if (!c.soportado) return c.iphoneFuera ? "ios" : "correo";
  if (c.permiso === "denied") return "correo";
  return "avisos";
}

export async function avisosAltaPara(
  origen: ContextoAvisosAlta["origen"], destino: string,
): Promise<PantallaAvisos | null> {
  const soportado = avisosSoportados();
  const permiso = typeof Notification === "undefined" ? "no-disponible" : Notification.permission;
  let suscrito = false;
  try {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const reg = await registroAvisos(2_000);
      suscrito = Boolean(await reg.pushManager.getSubscription());
    }
  } catch { /* Si no se puede consultar, se permite preguntar. */ }
  return pantallaAvisosAlta({ origen, destino, soportado, permiso,
    iphoneFuera: esIphoneFueraDeInicio(), preguntado: yaPreguntado(),
    pospuesto: avisosPospuestos(), suscrito });
}

export async function destinoConAvisos(origen: ContextoAvisosAlta["origen"], destino: string): Promise<string> {
  const variante = await avisosAltaPara(origen, destino);
  if (!variante) return destino;
  const desde = origen === "estrategia" ? "&desde=estrategia" : "";
  return "/avisos-alta?next=" + encodeURIComponent(destino) + desde;
}

const TRES_DIAS_MS = 3 * 24 * 60 * 60 * 1000;

/** El correo arranca activado solo en cuentas recién creadas; quien ya lo tenía apagado o es
 *  antiguo ve lo que eligió. */
export function correoInicial(avisosCorreo: boolean | undefined, creadaEn: string | undefined, ahora = Date.now()): boolean {
  if (avisosCorreo) return true;
  const creada = creadaEn ? Date.parse(creadaEn) : NaN;
  return Number.isFinite(creada) && ahora - creada < TRES_DIAS_MS;
}
