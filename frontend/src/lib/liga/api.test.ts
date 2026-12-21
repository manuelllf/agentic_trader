import { afterEach, describe, expect, it, vi } from "vitest";
import { crearReceta, getClasificacion, getYo, guardarIdioma, llamar } from "./api";
import { fijar, obtener } from "./cache";
import { sesionCaducada, tokenSesion } from "./supabase";

vi.mock("./supabase", () => ({ tokenSesion: vi.fn(), sesionCaducada: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe("guardado ligado a la cuenta del borrador", () => {
  it("no envía el contenido si la sesión pasó a otra cuenta", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "otra", token: "local", aal: "aal1" });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const resultado = await llamar("/liga/borradores/nueva", { method: "PUT", body: "{}" }, true, 1000, "original");
    expect(resultado).toContain("La sesión ha cambiado");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("guarda normalmente mientras sigue la cuenta original", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    const fetch = vi.fn().mockResolvedValue(new Response('{"revision":2}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await llamar("/liga/borradores/nueva", { method: "PUT", body: "{}" }, true, 1000, "original"))
      .toEqual({ revision: 2 });
    expect(fetch).toHaveBeenCalledOnce();
  });
});

describe("language preference ownership", () => {
  it("does not save a preference after the account changes", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "other", token: "local", aal: "aal1" });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(typeof await guardarIdioma("en", "original")).toBe("string");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("identifies a missing profile by HTTP status in either language", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"detail":"Profile not found."}', { status: 404 })));
    expect(await getYo()).toBeNull();
  });
});

describe("escrituras de estrategia", () => {
  it("guardar una receta invalida la ficha cacheada", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"id":9}', { status: 200 })));
    fijar("ficha:e1", "vieja");
    await crearReceta("e1", {} as never);
    expect(await obtener("ficha:e1", async () => "nueva")).toBe("nueva");
  });
});

describe("getClasificacion", () => {
  it("pide la primera página sin opción de orden", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"filas":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await getClasificacion();
    expect(String(fetch.mock.calls[0][0])).toContain("/liga/publico/clasificacion?desde=0&cuantos=50");
    expect(String(fetch.mock.calls[0][0])).not.toContain("orden=");
  });
});

describe("sesión opcional en rutas públicas", () => {
  it("sin sesión consulta clasificación sin Authorization ni error de sesión", async () => {
    vi.mocked(tokenSesion).mockResolvedValue(null);
    const fetch = vi.fn().mockResolvedValue(new Response('{"filas":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await getClasificacion()).toEqual({ filas: [] });
    expect(fetch.mock.calls[0][1].headers).not.toHaveProperty("Authorization");
  });

  it("con sesión envía el token en clasificación", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    const fetch = vi.fn().mockResolvedValue(new Response('{"filas":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    expect(await getClasificacion()).toEqual({ filas: [] });
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer local");
  });

  it("un 401 sin token conserva el error público sin caducar la sesión", async () => {
    vi.mocked(tokenSesion).mockResolvedValue(null);
    vi.mocked(sesionCaducada).mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"detail":"Acceso denegado"}', { status: 401 })));
    expect(await llamar("/liga/publico/clasificacion", {}, "opcional")).toBe("Acceso denegado");
    expect(sesionCaducada).not.toHaveBeenCalled();
  });

  it("un 401 con token sigue caducando la sesión", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.mocked(sesionCaducada).mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{}', { status: 401 })));
    expect(await llamar("/liga/publico/clasificacion", {}, "opcional")).toContain("sesión");
    expect(sesionCaducada).toHaveBeenCalledOnce();
  });
});
