import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Librería real (@supabase/supabase-js + auth-js instalados) con el adaptador de verdad
// (crearClient con nuestro fetch controlado), red falsa y llavero que trocea como el
// real (1800) y puede tardar o fallar al borrar: es lo que verá cerrar() en el dispositivo.
const red = vi.hoisted(() => ({
  mapa: new Map<string, string>(),
  llamadas: [] as { url: string; auth: string | null }[],
  secuencia: [] as string[],
  responder: null as null | ((url: string, init?: { signal?: AbortSignal | null; body?: unknown }) => Promise<Response> | Response),
  fallosBorrar: new Set<string>(),
  fallosUnaVez: new Set<string>(),
  navegadorUrl: "vennett://acceso/callback?code=codigo-b",
  colgarClave: null as string | null,
  soltarLectura: null as (() => void) | null,
  lecturaColgadaUsada: false,
}));

vi.mock("./entorno", () => ({
  entorno: {
    supabaseUrl: "https://ejemplo.supabase.co",
    supabaseClave: "clave-anonima",
    apiUrl: "https://api.ejemplo",
    webUrl: "https://vennett.app",
    versionApp: "1.0.0",
  },
}));

vi.mock("expo-secure-store", () => ({
  getItemAsync: async (clave: string) => {
    // Una sola lectura retenida (la de la reproducción): devuelve el valor capturado
    // al pedirla, aunque el mapa ya se haya borrado cuando se suelte.
    if (red.colgarClave === clave && !red.lecturaColgadaUsada) {
      red.lecturaColgadaUsada = true;
      const valor = red.mapa.get(clave) ?? null;
      return new Promise<string | null>((resolve) => { red.soltarLectura = () => resolve(valor); });
    }
    return red.mapa.get(clave) ?? null;
  },
  setItemAsync: async (clave: string, valor: string) => { red.mapa.set(clave, valor); },
  deleteItemAsync: async (clave: string) => {
    if (red.fallosBorrar.has(clave)) throw new Error("llavero_no_borra");
    if (red.fallosUnaVez.has(clave)) {
      red.fallosUnaVez.delete(clave);
      throw new Error("llavero_no_borra");
    }
    red.mapa.delete(clave);
  },
}));

vi.mock("expo-web-browser", () => ({
  openAuthSessionAsync: vi.fn(async () => ({ type: "success", url: red.navegadorUrl })),
}));

vi.mock("expo-apple-authentication", () => ({
  signInAsync: vi.fn(async () => { throw new Error("oauth_cancelado"); }),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));

async function redFetch(entrada: unknown, init?: { headers?: Record<string, string>; signal?: AbortSignal | null }) {
  const url = typeof entrada === "string"
    ? entrada
    : entrada instanceof URL
      ? entrada.href
      : (entrada as Request).url;
  const auth = init?.headers?.Authorization ?? init?.headers?.authorization ?? null;
  red.llamadas.push({ url, auth });
  if (red.responder) return red.responder(url, init);
  return new Response("{}", { status: 404 });
}

function colgada(signal?: AbortSignal | null): Promise<Response> {
  return new Promise((resolve, reject) => {
    const fallar = () => {
      const error = new Error("Aborted");
      error.name = "AbortError";
      reject(error);
    };
    if (signal?.aborted) {
      fallar();
      return;
    }
    signal?.addEventListener("abort", fallar, { once: true });
    // Colgada de verdad: solo la suelta una señal de aborto (la red muda).
    void resolve;
  });
}

const { sesiones } = await import("./sesion");
const { supabase, almacenSesion } = await import("./supabase");
const { fetchSupabase } = await import("./redCierre");

const CLAVE = "sb-ejemplo-auth-token";

function respuestaSesion(token: string, userId = "u1"): Response {
  const ahora = Math.floor(Date.now() / 1000);
  return new Response(JSON.stringify({
    access_token: token,
    refresh_token: `refresh-${token}`,
    expires_in: 3600,
    expires_at: ahora + 3600,
    token_type: "bearer",
    user: {
      id: userId, aud: "authenticated", role: "authenticated",
      email: "a@b.c", app_metadata: { provider: "email" }, user_metadata: {},
      created_at: new Date().toISOString(), factors: [],
    },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

async function sembrarSesion(token: string, userId = "u1", caducada = false) {
  const ahora = Math.floor(Date.now() / 1000);
  await almacenSesion.setItem(CLAVE, JSON.stringify({
    access_token: token,
    refresh_token: `refresh-${token}`,
    expires_at: caducada ? ahora - 3600 : ahora + 3600,
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: userId, aud: "authenticated", role: "authenticated",
      email: "a@b.c", app_metadata: { provider: "email" }, user_metadata: {},
      created_at: new Date().toISOString(),
    },
  }));
}

async function vaciarMicrotareas(veces = 8) {
  for (let i = 0; i < veces; i++) await new Promise((r) => setTimeout(r, 0));
}

function ruta(url: string, trozo: string) {
  return url.includes(trozo);
}

beforeAll(() => {
  (globalThis as { fetch: typeof fetch }).fetch = redFetch as typeof fetch;
});

beforeEach(() => {
  red.mapa.clear();
  red.llamadas.length = 0;
  red.secuencia.length = 0;
  red.responder = null;
  red.fallosBorrar.clear();
  red.fallosUnaVez.clear();
  red.colgarClave = null;
  red.soltarLectura = null;
  red.lecturaColgadaUsada = false;
});

// El fallo reintentable reintenta con backoff dentro del tick (30 s): saltando el reloj
// tras soltar, el bucle se rinde en su primera espera en vez de ocuparlo entero.
function saltarRelojMasAllaDelTick() {
  const original = Date.now.bind(Date);
  let extra = 35000;
  return vi.spyOn(Date, "now").mockImplementation(() => {
    extra += 10000;
    return original() + extra;
  });
}

async function esperarLecturaColgada() {
  for (let i = 0; i < 40 && !red.soltarLectura; i++) await vaciarMicrotareas(2);
  expect(red.soltarLectura).not.toBeNull();
}

describe("cerrar() con la librería real y el fetch controlado", () => {
  it("con red buena: la librería quita sesión y verificadores y revoca el token viejo en segundo plano", { timeout: 5000 }, async () => {
    await sembrarSesion("tok-viejo");
    red.responder = (url) => {
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    await sesiones.cerrar();

    // Al resolver, ya no queda nada de A (sesión troceada incluida) ni verificadores.
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    expect([...red.mapa.keys()].filter((k) => k.includes("code-verifier"))).toEqual([]);
    await vaciarMicrotareas();
    const global = red.llamadas.filter((l) => ruta(l.url, "/logout") && l.url.includes("scope=global"));
    expect(global.map((l) => l.auth)).toEqual([expect.stringContaining("tok-viejo")]);
  });

  it("con la red muda: nadie espera a la red (el fetch controlado responde al instante)", { timeout: 5000 }, async () => {
    await sembrarSesion("tok-viejo");
    red.responder = (_url, init) => colgada(init?.signal);

    await expect(sesiones.cerrar()).resolves.toBeUndefined();
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
  });

  it("con la sesión caducada: cerrar no espera ningún refresco real", { timeout: 5000 }, async () => {
    await sembrarSesion("tok-caducado", "u1", true);
    red.responder = (url, init) => {
      if (ruta(url, "/token")) return colgada(init?.signal);
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    await expect(sesiones.cerrar()).resolves.toBeUndefined();
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
  });

  it("refresco en vuelo: no resucita A, y los SIGNED_OUT llegan antes de que cerrar() resuelva", { timeout: 8000 }, async () => {
    // Token propio de este test: la librería cachea fallos de refresco por refresh token unos segundos.
    await sembrarSesion("tok-caducado-en-vuelo", "u1", true);
    red.responder = (url, init) => {
      if (ruta(url, "grant_type=refresh_token")) return colgada(init?.signal);
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };
    const salidas: (string | null)[] = [];
    const parar = sesiones.escuchar((sesion) => { salidas.push(sesion?.user.id ?? null); });

    // Refresco en vuelo de verdad: el mismo que dispararía el auto-refresh con la sesión caducada.
    const lectura = supabase.auth.refreshSession();
    for (let i = 0; i < 40 && !red.llamadas.some((l) => l.url.includes("grant_type=refresh_token")); i++) {
      await vaciarMicrotareas(2);
    }
    expect(red.llamadas.some((l) => l.url.includes("grant_type=refresh_token"))).toBe(true);

    let resuelto = false;
    const cierre = sesiones.cerrar().then(() => {
      resuelto = true;
      red.secuencia.push("cerrado");
    });
    await cierre;
    expect(resuelto).toBe(true);
    const salidasAlResolver = salidas.filter((id) => id === null).length;
    expect(salidasAlResolver).toBeGreaterThanOrEqual(1);

    // Lo que el refresco viejo pudiera soltar ya no manda: A no vuelve.
    await lectura.catch(() => undefined);
    await vaciarMicrotareas();
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    expect(await sesiones.obtener()).toBeNull();
    parar();
  });

  it("los verificadores PKCE por flujo y su índice no sobreviven a cerrar()", { timeout: 5000 }, async () => {
    await sembrarSesion("tok-viejo");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: "vennett://acceso/callback", skipBrowserRedirect: true },
    });
    expect(error).toBeNull();
    expect([...red.mapa.keys()].some((k) => k.includes("code-verifier"))).toBe(true);
    red.responder = (url) => {
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    await sesiones.cerrar();

    expect([...red.mapa.keys()].filter((k) => k.includes("code-verifier"))).toEqual([]);
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    expect(await almacenSesion.getItem(`${CLAVE}-user`)).toBeNull();
  });

  it("si borrar un trozo falla una vez, cerrar dice que no pudo y la siguiente pulsación sale", { timeout: 5000 }, async () => {
    await sembrarSesion("tok-viejo");
    red.fallosUnaVez.add(`${CLAVE}.0`);
    red.responder = (url) => {
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    await expect(sesiones.cerrar()).rejects.toThrow();
    // El contador se intentó también: sin él, la sesión ya no se puede leer.
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    await expect(sesiones.cerrar()).resolves.toBeUndefined();
  });

  it("si borrar un trozo de varios falla siempre, se intentan todos y el contador, y cerrar rechaza", { timeout: 5000 }, async () => {
    // Sesión de más de un trozo (token largo) para que .0 y .1 existan de verdad.
    await sembrarSesion(`tok-${"x".repeat(1900)}`, "u1", false);
    const cruda = red.mapa.get(`${CLAVE}.n`);
    expect(Number(cruda)).toBeGreaterThan(1);
    red.fallosBorrar.add(`${CLAVE}.1`);
    red.responder = (url) => {
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    await expect(sesiones.cerrar()).rejects.toThrow();
    expect(red.mapa.has(`${CLAVE}.0`)).toBe(false);
    expect(red.mapa.has(`${CLAVE}.n`)).toBe(false);
    expect(red.mapa.has(`${CLAVE}.1`)).toBe(true);
  });

  it("si el llavero nunca borra, cerrar() rechaza y avisa en vez de fingir la salida", { timeout: 5000 }, async () => {
    await sembrarSesion("tok-viejo");
    red.fallosBorrar.add(`${CLAVE}.0`);
    red.responder = (url) => {
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    await expect(sesiones.cerrar()).rejects.toThrow();
    // El contador sí se intentó: la sesión ya no se puede leer, aunque el trozo quede.
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    expect(red.mapa.has(`${CLAVE}.0`)).toBe(true);
    expect(red.llamadas.filter((l) => l.url.includes("scope=global"))).toEqual([]);
  });
});

describe("entrar B mientras se cierra A: la sesión nueva no se toca", () => {
  it("con contraseña: la petición de B sale solo después del cierre y B queda dentro", { timeout: 8000 }, async () => {
    await sembrarSesion("tok-viejo", "u1");
    let soltarPassword: (r: Response) => void = () => undefined;
    red.responder = (url) => {
      if (url.includes("grant_type=password")) {
        red.secuencia.push("password-pedida");
        return new Promise<Response>((resolve) => { soltarPassword = resolve; });
      }
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    const cierre = sesiones.cerrar().then(() => { red.secuencia.push("cerrado"); });
    const entrada = sesiones.entrarConCorreo("b@b.c", "clave-falsa");
    await vaciarMicrotareas();
    soltarPassword(respuestaSesion("tok-b", "u2"));

    expect(await entrada).toBe("ok");
    await cierre;
    expect(red.secuencia.indexOf("cerrado")).toBeLessThan(red.secuencia.indexOf("password-pedida"));
    expect(await almacenSesion.getItem(CLAVE)).toContain("tok-b");
    expect(red.llamadas.filter((l) => ruta(l.url, "/logout") && (l.auth ?? "").includes("tok-b"))).toEqual([]);
  });

  it("con Google en Android: el canje de B sale solo después del cierre y B queda dentro", { timeout: 8000 }, async () => {
    await sembrarSesion("tok-viejo", "u1");
    red.responder = (url) => {
      if (url.includes("grant_type=pkce")) {
        red.secuencia.push("pkce-pedido");
        return respuestaSesion("tok-b", "u2");
      }
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };

    const cierre = sesiones.cerrar().then(() => { red.secuencia.push("cerrado"); });
    const entrada = sesiones.entrarConGoogle();
    await entrada;
    await cierre;

    expect(red.secuencia.indexOf("cerrado")).toBeLessThan(red.secuencia.indexOf("pkce-pedido"));
    expect(await almacenSesion.getItem(CLAVE)).toContain("tok-b");
    expect(red.llamadas.filter((l) => ruta(l.url, "/logout") && (l.auth ?? "").includes("tok-b"))).toEqual([]);
  });
});

describe("un refresco viejo en marcha no resucita A tras cerrar (por token, no por tiempo)", () => {
  async function escenarioLecturaLenta(entrarB: boolean) {
    // Token propio de cada llamada: la librería cachea fallos de refresco por token.
    await sembrarSesion(entrarB ? "tok-a-lectura-con-b" : "tok-a-lectura-sin-b", "u1", true);
    let soltarRefresco: (r: Response) => void = () => undefined;
    let refrescoPedido = false;
    red.responder = (url) => {
      if (url.includes("grant_type=refresh_token")) {
        refrescoPedido = true;
        return new Promise<Response>((resolve) => { soltarRefresco = resolve; });
      }
      if (url.includes("grant_type=password")) return respuestaSesion("tok-b", "u2");
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };
    red.colgarClave = `${CLAVE}.0`;
    const lectura = supabase.auth.getSession();
    await esperarLecturaColgada();

    await sesiones.cerrar();
    if (entrarB) {
      expect(await sesiones.entrarConCorreo("b@b.c", "clave-falsa")).toBe("ok");
    }
    // Sin esto, la caché de fallos por token de la librería (del refresco que el
    // propio cierre intentó) respondería sin salir a la red y taparía el camino.
    (supabase.auth as unknown as { lastRefreshFailure: unknown }).lastRefreshFailure = null;
    red.soltarLectura?.();
    for (let i = 0; i < 40 && !refrescoPedido; i++) await vaciarMicrotareas(2);
    if (refrescoPedido) soltarRefresco(respuestaSesion("tok-A-renovado", "u1"));
    const reloj = saltarRelojMasAllaDelTick();
    await lectura.catch(() => undefined);
    reloj.mockRestore();
    await vaciarMicrotareas();
    return { refrescoPedido };
  }

  it("lectura lenta de getSession, sin B: A no vuelve y el refresco retirado ni siquiera sale", { timeout: 8000 }, async () => {
    const { refrescoPedido } = await escenarioLecturaLenta(false);
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    expect(await sesiones.obtener()).toBeNull();
    expect(refrescoPedido).toBe(false);
  });

  it("lectura lenta de getSession, con B dentro: A no pisa a B", { timeout: 8000 }, async () => {
    const { refrescoPedido } = await escenarioLecturaLenta(true);
    const guardada = await almacenSesion.getItem(CLAVE);
    expect(guardada).toContain("tok-b");
    expect(guardada).not.toContain("tok-A-renovado");
    expect((await sesiones.obtener())?.user.id).toBe("u2");
    expect(refrescoPedido).toBe(false);
  });

  it("el tick de refresco, sin B: A no vuelve tras cerrar", { timeout: 8000 }, async () => {
    const ahora = Math.floor(Date.now() / 1000);
    await almacenSesion.setItem(CLAVE, JSON.stringify({
      access_token: "tok-a-tick", refresh_token: "refresh-tok-a-tick",
      expires_at: ahora + 100, expires_in: 3600, token_type: "bearer",
      user: { id: "u1", aud: "authenticated", role: "authenticated", email: "a@b.c", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    }));
    let refrescoPedido = false;
    red.responder = (url) => {
      if (url.includes("grant_type=refresh_token")) {
        refrescoPedido = true;
        return respuestaSesion("tok-tick-renovado", "u1");
      }
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };
    red.colgarClave = `${CLAVE}.0`;
    const tick = (supabase.auth as unknown as { _autoRefreshTokenTick: () => Promise<void> })._autoRefreshTokenTick();
    await sesiones.cerrar();
    red.soltarLectura?.();
    const reloj = saltarRelojMasAllaDelTick();
    await tick.catch(() => undefined);
    reloj.mockRestore();
    await vaciarMicrotareas();

    expect(refrescoPedido).toBe(false);
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    expect(await sesiones.obtener()).toBeNull();
  });

  it("el tick de refresco, con B dentro: A no pisa a B y el refresco de B sí sale", { timeout: 8000 }, async () => {
    const ahora = Math.floor(Date.now() / 1000);
    await almacenSesion.setItem(CLAVE, JSON.stringify({
      access_token: "tok-a-tick-b", refresh_token: "refresh-tok-a-tick-b",
      expires_at: ahora + 100, expires_in: 3600, token_type: "bearer",
      user: { id: "u1", aud: "authenticated", role: "authenticated", email: "a@b.c", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
    }));
    red.responder = (url) => {
      if (url.includes("grant_type=refresh_token")) return respuestaSesion("tok-A-renovado", "u1");
      // Token de B propio de este test: el conjunto de vistos/retirados es de módulo y
      // un token repetido de otro test ya estaría retirado al cerrar este.
      if (url.includes("grant_type=password")) return respuestaSesion("tok-b-tick", "u2");
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };
    red.colgarClave = `${CLAVE}.0`;
    const tick = (supabase.auth as unknown as { _autoRefreshTokenTick: () => Promise<void> })._autoRefreshTokenTick();
    await esperarLecturaColgada();

    await sesiones.cerrar();
    expect(await sesiones.entrarConCorreo("b@b.c", "clave-falsa")).toBe("ok");
    red.soltarLectura?.();
    const reloj = saltarRelojMasAllaDelTick();
    await tick.catch(() => undefined);
    reloj.mockRestore();
    await vaciarMicrotareas();

    const guardada = await almacenSesion.getItem(CLAVE);
    expect(guardada).toContain("tok-b-tick");
    expect((await sesiones.obtener())?.user.id).toBe("u2");
    // El refresco de B (su propio token, no retirado) sí puede salir.
    const refrescoB = await supabase.auth.refreshSession().catch(() => null);
    expect(red.llamadas.some((l) => l.url.includes("grant_type=refresh_token"))).toBe(true);
    expect(refrescoB?.data.session?.access_token).toBe("tok-A-renovado");
  });

  it("una petición que no es de auth en vuelo durante el cierre no se aborta", { timeout: 8000 }, async () => {
    await sembrarSesion("tok-viejo");
    let soltar: (r: Response) => void = () => undefined;
    red.responder = (url) => {
      if (url.includes("/logout")) return new Response(null, { status: 204 });
      return new Promise<Response>((resolve) => { soltar = resolve; });
    };
    const peticion = fetchSupabase("https://api.ejemplo/liga/yo");
    await vaciarMicrotareas();
    const cierre = sesiones.cerrar();
    await vaciarMicrotareas();
    soltar(new Response("{}", { status: 200 }));
    await expect(peticion).resolves.toMatchObject({ status: 200 });
    await cierre;
  });
});

describe("al cerrar se retiran todos los refresh tokens vistos, no solo el guardado", () => {
  async function escenarioRotacion(tag: string, entrar: "b" | "a-de-nuevo" | null) {
    const r1 = `refresh-${tag}-r1`;
    const r2 = `refresh-${tag}-r2`;
    const sesionCon = (access: string, refresh: string) => JSON.stringify({
      access_token: access, refresh_token: refresh,
      expires_at: Math.floor(Date.now() / 1000) - 3600, expires_in: 3600, token_type: "bearer",
      user: {
        id: "u1", aud: "authenticated", role: "authenticated", email: "a@b.c",
        app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
      },
    });
    await almacenSesion.setItem(CLAVE, sesionCon(`tok-${tag}-r1`, r1));
    let pedidoR1 = false;
    red.responder = (url, init) => {
      if (url.includes("grant_type=refresh_token")) {
        const cuerpo = typeof init?.body === "string" ? init.body : "";
        if (cuerpo.includes(r1)) {
          pedidoR1 = true;
          return respuestaSesion(`tok-${tag}-renovado`, "u1");
        }
        if (cuerpo.includes(`refresh-tok-${tag}-a3`)) {
          return respuestaSesion(`tok-${tag}-a4`, "u1");
        }
        return new Response("{}", { status: 404 });
      }
      if (url.includes("grant_type=password")) {
        return respuestaSesion(entrar === "b" ? "tok-b-rot" : `tok-${tag}-a3`, entrar === "b" ? "u2" : "u1");
      }
      if (ruta(url, "/logout")) return new Response(null, { status: 204 });
      return new Response("{}", { status: 404 });
    };
    red.colgarClave = `${CLAVE}.0`;
    const lectura = supabase.auth.getSession();
    await esperarLecturaColgada();

    // La sesión rota de R1 a R2 justo antes de cerrar: el almacén ya guarda R2.
    await almacenSesion.setItem(CLAVE, sesionCon(`tok-${tag}-r2`, r2));
    await sesiones.cerrar();
    if (entrar) expect(await sesiones.entrarConCorreo("b@b.c", "clave-falsa")).toBe("ok");

    (supabase.auth as unknown as { lastRefreshFailure: unknown }).lastRefreshFailure = null;
    red.soltarLectura?.();
    for (let i = 0; i < 40 && !pedidoR1; i++) await vaciarMicrotareas(2);
    const reloj = saltarRelojMasAllaDelTick();
    await lectura.catch(() => undefined);
    reloj.mockRestore();
    await vaciarMicrotareas();
    return { pedidoR1 };
  }

  it("rotación R1 a R2, sin B: el refresco con R1 ni sale y A no vuelve", { timeout: 8000 }, async () => {
    const { pedidoR1 } = await escenarioRotacion("rot-sin-b", null);
    expect(pedidoR1).toBe(false);
    expect(await almacenSesion.getItem(CLAVE)).toBeNull();
    expect(await sesiones.obtener()).toBeNull();
  });

  it("rotación R1 a R2, con B dentro: R1 no pisa a B", { timeout: 8000 }, async () => {
    const { pedidoR1 } = await escenarioRotacion("rot-con-b", "b");
    expect(pedidoR1).toBe(false);
    const guardada = await almacenSesion.getItem(CLAVE);
    expect(guardada).toContain("tok-b-rot");
    expect(guardada).not.toContain("rot-con-b-renovado");
    expect((await sesiones.obtener())?.user.id).toBe("u2");
  });

  it("rotación R1 a R2 y A vuelve a entrar: su sesión nueva no se toca y su refresco sí sale", { timeout: 8000 }, async () => {
    const { pedidoR1 } = await escenarioRotacion("rot-a-de-nuevo", "a-de-nuevo");
    expect(pedidoR1).toBe(false);
    const guardada = await almacenSesion.getItem(CLAVE);
    expect(guardada).toContain("tok-rot-a-de-nuevo-a3");
    expect((await sesiones.obtener())?.user.id).toBe("u1");
    const refresco = await supabase.auth.refreshSession().catch(() => null);
    expect(refresco?.data.session?.access_token).toBe("tok-rot-a-de-nuevo-a4");
    expect(pedidoR1).toBe(false);
  });
});
