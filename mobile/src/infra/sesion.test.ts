import { beforeEach, describe, expect, it, vi } from "vitest";
import { sesiones } from "./sesion";

const auth = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  signOut: vi.fn(),
  adminSignOut: vi.fn(),
  signInPassword: vi.fn(),
  signInOAuth: vi.fn(),
  setSession: vi.fn(),
  signInOtp: vi.fn(),
  almacen: new Map<string, string>(),
}));

vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      exchangeCodeForSession: auth.exchangeCodeForSession,
      signInWithOAuth: auth.signInOAuth,
      signInWithOtp: auth.signInOtp,
      signInWithPassword: auth.signInPassword,
      signInWithIdToken: vi.fn(),
      getSession: vi.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      setSession: auth.setSession,
      signOut: auth.signOut,
      updateUser: vi.fn(),
      refreshSession: vi.fn(),
      mfa: {
        getAuthenticatorAssuranceLevel: vi.fn(),
        listFactors: vi.fn(async () => ({ data: { totp: [], all: [] } })),
        enroll: vi.fn(),
        unenroll: vi.fn(),
        challengeAndVerify: vi.fn(),
      },
      oauth: {
        listGrants: vi.fn(async () => ({ data: [], error: null })),
        revokeGrant: vi.fn(),
      },
      admin: { signOut: auth.adminSignOut },
    },
  },
  almacenSesion: {
    getItem: vi.fn(async (clave: string) => auth.almacen.get(clave) ?? null),
    setItem: vi.fn(async (clave: string, valor: string) => { auth.almacen.set(clave, valor); }),
    removeItem: vi.fn(async (clave: string) => { auth.almacen.delete(clave); }),
  },
  claveSesionSupabase: "sb-ejemplo-auth-token",
  empezarCierreRed: vi.fn(),
  terminarCierreRed: vi.fn(),
}));

vi.mock("expo-web-browser", () => ({
  openAuthSessionAsync: vi.fn(async () => ({ type: "dismiss" })),
}));

vi.mock("expo-apple-authentication", () => ({
  signInAsync: vi.fn(),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));

const guardar = (token: string) =>
  auth.almacen.set("sb-ejemplo-auth-token", JSON.stringify({ access_token: token }));
const borrado = () => !auth.almacen.has("sb-ejemplo-auth-token");
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("canjearCodigo", () => {
  beforeEach(() => {
    auth.exchangeCodeForSession.mockReset();
    auth.signOut.mockReset();
    // Como la librería de verdad: el signOut local quita la sesión del almacén.
    auth.signOut.mockImplementation(async () => {
      auth.almacen.delete("sb-ejemplo-auth-token");
      auth.almacen.delete("sb-ejemplo-auth-token-user");
      return { error: null };
    });
    auth.adminSignOut.mockReset();
    auth.adminSignOut.mockResolvedValue({ data: null, error: null });
    auth.signInPassword.mockReset();
    auth.signInOAuth.mockReset();
    auth.setSession.mockReset();
    auth.almacen.clear();
  });

  it("dos llamadas a la vez con el mismo código lo canjean una sola vez", async () => {
    let resolver!: (valor: { error: null }) => void;
    auth.exchangeCodeForSession.mockReturnValueOnce(new Promise((resolve) => { resolver = resolve; }));
    const primero = sesiones.canjearCodigo("codigo-en-curso");
    const segundo = sesiones.canjearCodigo("codigo-en-curso");
    resolver({ error: null });
    await Promise.all([primero, segundo]);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("codigo-en-curso");
  });

  it("repetir un código ya canjeado no lo vuelve a canjear", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    await sesiones.canjearCodigo("codigo-hecho");
    await sesiones.canjearCodigo("codigo-hecho");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });

  it("un código nuevo sí se canjea aunque haya otro canjeado antes", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    await sesiones.canjearCodigo("codigo-viejo");
    await sesiones.canjearCodigo("codigo-nuevo");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
  });

  it("si el canje falla, el mismo código se puede reintentar", async () => {
    auth.exchangeCodeForSession
      .mockResolvedValueOnce({ error: new Error("sin_red") })
      .mockResolvedValueOnce({ error: null });
    await expect(sesiones.canjearCodigo("codigo-reintentable")).rejects.toThrow("sin_red");
    await sesiones.canjearCodigo("codigo-reintentable");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
  });

  it("al cerrar sesión se olvida el código usado y el mismo enlace vuelve a llamar a Supabase", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    await sesiones.canjearCodigo("codigo-tras-cerrar");
    await sesiones.cerrar();
    await sesiones.canjearCodigo("codigo-tras-cerrar");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
  });

  it("un enlace ya usado tras cerrar sesión falla en Supabase en vez de dar éxito sin sesión", async () => {
    auth.exchangeCodeForSession
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: new Error("codigo_usado") });
    await sesiones.canjearCodigo("codigo-reusado");
    await sesiones.cerrar();
    await expect(sesiones.canjearCodigo("codigo-reusado")).rejects.toThrow("codigo_usado");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
  });

  it("olvidarCodigos hace que el mismo código vuelva a llamar a Supabase", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    await sesiones.canjearCodigo("codigo-ya-usado");
    sesiones.olvidarCodigos();
    await sesiones.canjearCodigo("codigo-ya-usado");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
  });

  it("con éxito: fuera del dispositivo primero y revocación global con el token viejo", async () => {
    auth.almacen.set("sb-ejemplo-auth-token", JSON.stringify({ access_token: "tok-viejo" }));
    await sesiones.cerrar();
    expect(auth.almacen.has("sb-ejemplo-auth-token")).toBe(false);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(auth.adminSignOut).toHaveBeenCalledWith("tok-viejo", "global");
  });

  it("tras cerrar, reusar el mismo código vuelve a llamar a Supabase (el canje se olvida)", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    await sesiones.canjearCodigo("codigo-x");
    auth.almacen.set("sb-ejemplo-auth-token", JSON.stringify({ access_token: "tok-viejo" }));

    await expect(sesiones.cerrar()).resolves.toBeUndefined();

    expect(auth.almacen.has("sb-ejemplo-auth-token")).toBe(false);
    expect(auth.adminSignOut).toHaveBeenCalledWith("tok-viejo", "global");
    await sesiones.canjearCodigo("codigo-x");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
  });

  it("si tras el signOut la sesión sigue en el almacén, reintenta una vez", async () => {
    guardar("tok-viejo");
    auth.signOut
      .mockImplementationOnce(async () => ({ error: null }))
      .mockImplementationOnce(async () => {
        auth.almacen.delete("sb-ejemplo-auth-token");
        return { error: null };
      });
    await sesiones.cerrar();
    expect(auth.signOut).toHaveBeenCalledTimes(2);
    expect(borrado()).toBe(true);
  });

  it("si la sesión sigue en el almacén tras el reintento, cerrar rechaza y no revoca nada", async () => {
    guardar("tok-viejo");
    auth.signOut.mockImplementation(async () => ({ error: null }));
    await expect(sesiones.cerrar()).rejects.toThrow();
    expect(auth.signOut).toHaveBeenCalledTimes(2);
    expect(auth.adminSignOut).not.toHaveBeenCalled();
    expect(borrado()).toBe(false);
  });

  it("una segunda pulsación reutiliza la misma promesa de cierre", async () => {
    guardar("tok-viejo");
    let soltar: () => void = () => undefined;
    auth.signOut.mockImplementation(() => new Promise<{ error: null }>((resolve) => {
      soltar = () => {
        auth.almacen.delete("sb-ejemplo-auth-token");
        resolve({ error: null });
      };
    }));
    const primero = sesiones.cerrar();
    const segundo = sesiones.cerrar();
    expect(segundo).toBe(primero);
    await flush();
    soltar();
    await primero;
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });

  it("entrar con contraseña espera a que el cierre termine antes de empezar", async () => {
    guardar("tok-viejo");
    let soltar: () => void = () => undefined;
    auth.signOut.mockImplementation(() => new Promise<{ error: null }>((resolve) => {
      soltar = () => {
        auth.almacen.delete("sb-ejemplo-auth-token");
        resolve({ error: null });
      };
    }));
    auth.signInPassword.mockResolvedValue({ error: null });
    const cierre = sesiones.cerrar();
    const entrada = sesiones.entrarConCorreo("b@b.c", "clave-falsa");
    await flush();
    expect(auth.signInPassword).not.toHaveBeenCalled();
    soltar();
    await cierre;
    expect(await entrada).toBe("ok");
    expect(auth.signInPassword).toHaveBeenCalledTimes(1);
  });

  it("instalar una sesión externa espera al cierre antes de guardarla", async () => {
    guardar("tok-viejo");
    let soltar: () => void = () => undefined;
    auth.signOut.mockImplementation(() => new Promise<{ error: null }>((resolve) => {
      soltar = () => {
        auth.almacen.delete("sb-ejemplo-auth-token");
        resolve({ error: null });
      };
    }));
    auth.setSession.mockResolvedValue({ error: null });
    const cierre = sesiones.cerrar();
    const instalacion = sesiones.instalar({ access_token: "tok-b", refresh_token: "refresh-b" });
    await flush();
    expect(auth.setSession).not.toHaveBeenCalled();
    soltar();
    await cierre;
    await instalacion;
    expect(auth.setSession).toHaveBeenCalledWith({ access_token: "tok-b", refresh_token: "refresh-b" });
  });

  it("pedir el enlace al correo espera al cierre antes de empezar", async () => {
    guardar("tok-viejo");
    let soltar: () => void = () => undefined;
    auth.signOut.mockImplementation(() => new Promise<{ error: null }>((resolve) => {
      soltar = () => {
        auth.almacen.delete("sb-ejemplo-auth-token");
        resolve({ error: null });
      };
    }));
    auth.signInOtp.mockResolvedValue({ error: null });
    const cierre = sesiones.cerrar();
    const enlace = sesiones.enlaceAcceso("b@b.c");
    await flush();
    expect(auth.signInOtp).not.toHaveBeenCalled();
    soltar();
    await cierre;
    await enlace;
    expect(auth.signInOtp).toHaveBeenCalledTimes(1);
  });

  it("sin token guardado no hay revocación, pero el cierre local igualmente se lanza", async () => {
    await expect(sesiones.cerrar()).resolves.toBeUndefined();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(auth.adminSignOut).not.toHaveBeenCalled();
  });

  it("tras cerrar sesión, un enlace nuevo sí se canjea", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    await sesiones.canjearCodigo("codigo-antes-salir");
    await sesiones.cerrar();
    await sesiones.canjearCodigo("codigo-despues-salir");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledTimes(2);
    expect(auth.exchangeCodeForSession).toHaveBeenLastCalledWith("codigo-despues-salir");
  });
});
