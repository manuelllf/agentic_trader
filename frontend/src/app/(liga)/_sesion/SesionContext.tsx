"use client";

// Sesión y perfil (`Yo`) resueltos UNA sola vez por encima de todas las pantallas de `(liga)`
// (montado en `layout.tsx`), no en cada `page.tsx`: así cambiar de pestaña no repite
// `getSession` + `GET /liga/yo`, y `Sesion.tsx` no parpadea porque no se remonta.
//
// `estado` nunca vuelve a "cargando" tras la primera resolución: en un `onAuthStateChange`
// posterior (entrar, salir, refresco de token) se pasa directo a "fuera"/"dentro", así ninguna
// pantalla pierde por un instante lo último que sabía de la sesión.

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { debeCompletarCuenta } from "@/lib/liga/cuenta";
import { sessionViewKey } from "@/lib/liga/sessionView";
import { EVENTO_FALTA_AAL2, getYo, type Yo } from "@/lib/liga/api";
import { fetchPrivado } from "@/lib/liga/avisoAal2";
import { supabase, tokenSesion, useSupabase } from "@/lib/liga/supabase";
import { fijarSesionCaliente, limpiarPrivado, restaurarCalientePrivado, useCache } from "@/lib/liga/cache";
import { adoptarArranquePantalla, sembrarPantalla } from "@/lib/liga/pantalla";
import { borrarEnlaceRecuperacion } from "@/lib/liga/enlaceRecuperacion";
import { useLanguage } from "@/i18n/Provider";
import { rutaEnIdioma } from "@/i18n/rutas";
import { aplicarTema, CLAVE_SESION } from "@/lib/temaRuta";

import { API_URL } from "@/lib/apiOrigen";
const INTERVALO_ACTIVIDAD_MS = 60_000;

// Restaurar y sembrar van en layout (tras hidratar, antes de los efectos de las pantallas):
// lo sembrado llega antes de que cada pantalla pida lo mismo por su cuenta.
const useLayoutEfecto = typeof window === "undefined" ? useEffect : useLayoutEffect;

async function registrarVisita(): Promise<void> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const sesion = await tokenSesion(ctrl.signal);
    if (!sesion) return;
    await fetchPrivado(`${API_URL}/liga/visitas/actividad`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sesion.token}` },
      cache: "no-store",
      keepalive: true,
      signal: ctrl.signal,
    });
  } catch {
    // La auditoría no debe impedir el uso de la cuenta ni cambiar su estado de sesión.
  } finally {
    clearTimeout(timer);
  }
}

export type EstadoSesion = "cargando" | "fuera" | "dentro";

/** Destino al que manda la guarda E4 cuando el servidor exige el segundo paso: a entrar
 * con el destino actual en `next`, salvo en las pantallas que deben funcionar en aal1
 * (entrar mismo y la página del enlace de recuperación), para no entrar en bucle. */
export function destinoSiFaltaAal2(pathname: string, search: string): string | null {
  const limpia = pathname.replace(/^\/en(?=\/|$)/, "") || "/";
  if (limpia.startsWith("/entrar") || limpia.startsWith("/sign-in")
      || limpia.startsWith("/cuenta/verificacion/recuperar")) {
    return null;
  }
  return `/entrar?next=${encodeURIComponent(pathname + search)}`;
}

type ContextoSesion = {
  estado: EstadoSesion;
  yo: Yo | null;
  /** Con sesión, pero `GET /liga/yo` no ha dado nada: para enseñar un error con salida en vez de
   *  un esqueleto eterno. */
  yoFallo: boolean;
  email: string | null;
  refrescarYo: () => void;
  cerrarSesion: () => Promise<void>;
};

const Contexto = createContext<ContextoSesion | null>(null);

export function SesionProvider({ children }: { children: ReactNode }) {
  const { setAccount, locale } = useLanguage();
  const sb = useSupabase();
  const pathname = usePathname();
  const router = useRouter();
  const [estado, setEstado] = useState<EstadoSesion>("cargando");
  const [email, setEmail] = useState<string | null>(null);
  const [uid, setUid] = useState<string | null>(null);
  // Sin cliente de Supabase no hay sesión que esperar: se es visitante, marcado durante el render.
  if (sb === null && estado !== "fuera") setEstado("fuera");

  // Sesión ya guardada y vigente leída en el acto: adelanta `dentro` sin esperar a `getSession`;
  // la resolución de abajo confirma o corrige, y si no cuadra purga lo que entró con la lectura.
  const uidOptimista = useRef<string | null>(null);
  useLayoutEfecto(() => {
    if (estado !== "cargando") return;
    try {
      const cruda = localStorage.getItem(CLAVE_SESION);
      if (!cruda) return;
      const guardada = JSON.parse(cruda) as { access_token?: string; user?: { id?: string; email?: string } };
      const token = guardada.access_token;
      const id = guardada.user?.id;
      if (!token || !id) return;
      const partes = token.split(".");
      if (partes.length !== 3) return;
      const pl = JSON.parse(atob(partes[1].replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
      if (!pl.exp || pl.exp * 1000 < Date.now() + 30000) return;
      uidOptimista.current = id;
      setUid(id);
      setEmail(guardada.user?.email ?? null);
      setEstado("dentro");
    } catch {
      // Sin lectura válida se espera a getSession como siempre.
    }
  }, [estado]);

  useEffect(() => {
    if (sb === undefined || sb === null) return;
    let vivo = true;
    // Si la sesión no llega a resolverse (red, almacenamiento bloqueado), no se queda todo en
    // blanco esperándola: se sigue como visitante.
    const limite = setTimeout(() => setEstado((e) => (e === "cargando" ? "fuera" : e)), 6000);
    sb.auth.getSession().then(({ data }) => {
      if (!vivo) return;
      if (uidOptimista.current && data.session?.user.id !== uidOptimista.current) limpiarPrivado();
      uidOptimista.current = null;
      setEmail(data.session?.user.email ?? null);
      setUid(data.session?.user.id ?? null);
      setEstado(data.session ? "dentro" : "fuera");
    });
    let uidAnterior: string | null | undefined;
    const { data: sub } = sb.auth.onAuthStateChange((_evento, sesion) => {
      setEmail(sesion?.user.email ?? null);
      setUid(sesion?.user.id ?? null);
      setEstado(sesion ? "dentro" : "fuera");
      // Otra pestaña cerró o cambió de cuenta: lo cacheado era de la anterior.
      const uid = sesion?.user.id ?? null;
      if (uidOptimista.current && uid !== uidOptimista.current) {
        limpiarPrivado();
        uidOptimista.current = null;
      }
      if (uidAnterior !== undefined && uid !== uidAnterior) {
        limpiarPrivado();
      }
      uidAnterior = uid;
    });
    return () => {
      vivo = false;
      clearTimeout(limite);
      sub.subscription.unsubscribe();
    };
  }, [sb]);

  // La sesión restaurada cuenta igual que una recién iniciada. Los siguientes avisos salen de
  // interacción humana o de volver a una pestaña visible; no hay sondeo en segundo plano.
  useEffect(() => {
    if (estado !== "dentro" || !uid) return;
    let ultimoEnvio = 0;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    let vivo = true;
    const enviar = () => {
      if (!vivo || document.visibilityState !== "visible") return;
      ultimoEnvio = Date.now();
      void registrarVisita();
    };
    const actividadHumana = () => {
      if (document.visibilityState !== "visible" || temporizador) return;
      const espera = Math.max(0, INTERVALO_ACTIVIDAD_MS - (Date.now() - ultimoEnvio));
      temporizador = setTimeout(() => {
        temporizador = undefined;
        enviar();
      }, espera);
    };
    const cambioVisibilidad = () => {
      if (document.visibilityState !== "visible") {
        if (temporizador) clearTimeout(temporizador);
        temporizador = undefined;
      } else if (Date.now() - ultimoEnvio >= INTERVALO_ACTIVIDAD_MS) {
        enviar();
      }
    };

    enviar();
    const eventos: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "touchstart", "scroll"];
    eventos.forEach((evento) => window.addEventListener(evento, actividadHumana, { passive: true }));
    document.addEventListener("visibilitychange", cambioVisibilidad);
    return () => {
      vivo = false;
      if (temporizador) clearTimeout(temporizador);
      eventos.forEach((evento) => window.removeEventListener(evento, actividadHumana));
      document.removeEventListener("visibilitychange", cambioVisibilidad);
    };
  }, [estado, uid]);

  useLayoutEfecto(() => {
    adoptarArranquePantalla();
  }, []);

  // Lo guardado en visitas anteriores vuelve solo para este usuario, en el efecto previo a las
  // lecturas de abajo: entra en caché antes de que `yo` pida nada y sin tocar el render.
  useLayoutEfecto(() => {
    if (estado === "dentro" && uid) {
      fijarSesionCaliente(uid, true);
      restaurarCalientePrivado(uid);
      sembrarPantalla();
    } else if (estado === "fuera") {
      fijarSesionCaliente(null, true);
    }
  }, [estado, uid]);

  // En las públicas el perfil no se pide al abrir; llega en segundo plano para que el lateral,
  // la campana y salir se vean igual que en la app.
  const publicaSinYo = esRutaPublicaSinYo(pathname);
  const [yoEnIdle, setYoEnIdle] = useState(false);
  useEffect(() => {
    if (!publicaSinYo || yoEnIdle) return;
    let cancelado = false;
    const hacer = () => { if (!cancelado) setYoEnIdle(true); };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | undefined;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    if (typeof w.requestIdleCallback === "function") idleId = w.requestIdleCallback(hacer, { timeout: 3000 });
    else temporizador = setTimeout(hacer, 1200);
    return () => {
      cancelado = true;
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
      if (temporizador !== undefined) clearTimeout(temporizador);
    };
  }, [publicaSinYo, yoEnIdle]);

  const { datos: yo, fallo: yoFalla, refrescar } =
    useCache<Yo | null>(
      estado === "dentro" && (!publicaSinYo || yoEnIdle) ? "yo" : null, getYo);

  useEffect(() => {
    if (estado === "fuera") setAccount(null);
    else if (uid && yo) setAccount({ id: uid, locale: yo.idioma ?? null });
  }, [estado, uid, yo, setAccount]);

  // Entrar o salir sin recargar mueve el tema de las pantallas según sesión en el acto.
  useEffect(() => {
    if (estado === "cargando") return;
    aplicarTema(pathname, estado === "dentro");
  }, [estado, pathname]);

  useEffect(() => {
    if (estado === "dentro" && debeCompletarCuenta(yo?.pendiente === true, pathname)) {
      router.replace(`/completar?next=${encodeURIComponent(pathname + window.location.search)}`);
    }
  }, [estado, yo?.pendiente, pathname, router]);

  // E4: el servidor deniega con `falta_aal2` a quien tiene factor y entró solo con la
  // contraseña; se pide el código una vez por destino, conservándolo en `next`.
  const destinoAal2Ref = useRef<string | null>(null);
  useEffect(() => {
    const ir = () => {
      const destino = destinoSiFaltaAal2(pathname, window.location.search);
      if (!destino || destinoAal2Ref.current === destino) return;
      destinoAal2Ref.current = destino;
      router.replace(rutaEnIdioma(destino, locale));
    };
    window.addEventListener(EVENTO_FALTA_AAL2, ir);
    return () => window.removeEventListener(EVENTO_FALTA_AAL2, ir);
  }, [pathname, router, locale]);

  const cerrarSesion = async () => {
    await supabase()?.auth.signOut();
    borrarEnlaceRecuperacion();
    limpiarPrivado();
    setEstado("fuera");
  };

  const valor = useMemo<ContextoSesion>(
    () => ({ estado, yo: yo ?? null, yoFallo: yoFalla || yo === null, email,
             refrescarYo: refrescar, cerrarSesion }),
    [estado, yo, yoFalla, email, refrescar],
  );

  return <Contexto.Provider value={valor}><div key={sessionViewKey(pathname, uid)} className="sesion-contenido">{children}</div></Contexto.Provider>;
}

const RUTAS_PUBLICAS_SIN_YO = [
  "/como-funciona", "/estrategias", "/calculadoras", "/aprender", "/pantallas", "/legal",
  "/contacto", "/quienes-somos", "/politica-editorial", "/mcp", "/blog", "/criptico",
];

/** En las páginas públicas nadie lee el perfil: no se pide `/yo` con sesión abierta. */
export function esRutaPublicaSinYo(pathname: string): boolean {
  const limpia = pathname.replace(/^\/en(?=\/|$)/, "") || "/";
  return limpia === "/" || RUTAS_PUBLICAS_SIN_YO.some((p) => limpia === p || limpia.startsWith(`${p}/`));
}

export function useSesion(): ContextoSesion {
  const ctx = useContext(Contexto);
  if (!ctx) throw new Error("useSesion() solo vale dentro de <SesionProvider>.");
  return ctx;
}

/** Para pantallas que exigen sesión: en cuanto se sabe que no hay, manda a `/entrar?next=...`
 *  (mismo destino de siempre) sin tener que repetir el `getSession` en cada `page.tsx`. */
export function useSesionRequerida(next: string): ContextoSesion {
  const ctx = useSesion();
  const { locale } = useLanguage();
  const router = useRouter();
  useEffect(() => {
    if (ctx.estado === "fuera") router.replace(rutaEnIdioma(`/entrar?next=${encodeURIComponent(next)}`, locale));
  }, [ctx.estado, next, router, locale]);
  return ctx;
}

/** Para la portada (D3, `(liga)/page.tsx`): en cuanto hay sesión, salta a `/liga` sin enseñar
 *  nada de la portada mientras tanto (igual que antes, sin parpadeo). */
export function useRedirigirSiHaySesion(): EstadoSesion {
  const { estado } = useSesion();
  const { locale } = useLanguage();
  const router = useRouter();
  useEffect(() => {
    if (estado === "dentro") router.replace(rutaEnIdioma("/liga", locale));
  }, [estado, router, locale]);
  return estado;
}
