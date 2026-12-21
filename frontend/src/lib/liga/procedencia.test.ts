// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tokenSesion } from "./supabase";
import {
  capturarProcedencia,
  codificarProcedencia,
  decodificarProcedencia,
  enviarProcedencia,
  leerProcedencia,
  reiniciarProcedencia,
  urlVueltaAuth,
} from "./procedencia";

vi.mock("./supabase", () => ({
  tokenSesion: vi.fn(),
}));

beforeEach(() => {
  reiniciarProcedencia();
  document.documentElement.lang = "es";
  window.history.replaceState(null, "", "/");
  Object.defineProperty(document, "referrer", { value: "", configurable: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("captura en memoria", () => {
  it("captura una sola vez al cargar y conserva la primera llegada tras navegar", () => {
    window.history.replaceState(
      null,
      "",
      "/blog/como-empezar?utm_source=LinkedIn&utm_medium=Social&utm_campaign=Dic_2026&gclid=secreto",
    );
    Object.defineProperty(document, "referrer", { value: "https://www.google.com/search?q=vennett", configurable: true });
    const primera = capturarProcedencia();
    expect(primera).toEqual({
      plataforma: "web",
      idioma: "es",
      ruta: "/blog/como-empezar",
      referente: "www.google.com",
      utm_source: "linkedin",
      utm_medium: "social",
      utm_campaign: "dic_2026",
    });

    // Navegación posterior sin recarga: no sobrescribe la llegada original.
    window.history.replaceState(null, "", "/registrar?utm_source=otra");
    Object.defineProperty(document, "referrer", { value: "https://x.com/alguien", configurable: true });
    expect(capturarProcedencia()).toEqual(primera);
    expect(leerProcedencia()).toEqual(primera);
  });

  it("no escribe nada en cookies, localStorage ni sessionStorage", () => {
    const cookieSet = vi.fn();
    const localSet = vi.spyOn(Storage.prototype, "setItem");
    Object.defineProperty(document, "cookie", { set: cookieSet, get: () => "", configurable: true });
    window.history.replaceState(null, "", "/como-funciona?utm_source=x");
    capturarProcedencia();
    expect(cookieSet).not.toHaveBeenCalled();
    expect(localSet).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it("recorta rutas con codigos o tokens al primer tramo", () => {
    window.history.replaceState(null, "", "/privadas/TOKEN-SECRETO-123");
    expect(capturarProcedencia()?.ruta).toBe("/privadas");

    reiniciarProcedencia();
    window.history.replaceState(null, "", "/criptico/baja/tok_999");
    expect(capturarProcedencia()?.ruta).toBe("/criptico");

    reiniciarProcedencia();
    window.history.replaceState(null, "", "/blog/boletin/confirmar/abc123");
    expect(capturarProcedencia()?.ruta).toBe("/blog");
  });

  it("guarda referente propio como interno y descarta valores invalidos o correos en utm", () => {
    window.history.replaceState(null, "", "/en/learn/what-is-vennett?utm_source=persona@correo.com&utm_medium=ok-1&utm_campaign=" + "a".repeat(61));
    Object.defineProperty(document, "referrer", { value: "https://vennett.app/blog/uno", configurable: true });
    expect(capturarProcedencia()).toEqual({
      plataforma: "web",
      idioma: "en",
      ruta: "/en/learn/what-is-vennett",
      referente: "interno",
      utm_medium: "ok-1",
    });
  });

  it("descarta referentes con protocolos no http/https", () => {
    Object.defineProperty(document, "referrer", { value: "javascript:alert(1)", configurable: true });
    expect(capturarProcedencia()?.referente).toBeUndefined();
  });
});

describe("ida y vuelta de de", () => {
  it("codifica y decodifica los campos validos sin datos personales", () => {
    const origen = {
      plataforma: "web" as const,
      idioma: "es" as const,
      ruta: "/blog/guia",
      referente: "www.google.com",
      utm_source: "linkedin",
      utm_medium: "post",
      utm_campaign: "dic2026",
    };
    const de = codificarProcedencia(origen);
    expect(de).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodificarProcedencia(de)).toEqual(origen);
  });

  it("descarta basura o manipulaciones en de y recorta rutas privadas", () => {
    expect(decodificarProcedencia(null)).toBeNull();
    expect(decodificarProcedencia("")).toBeNull();
    expect(decodificarProcedencia("no-es-base64!!!")).toBeNull();
    expect(decodificarProcedencia("a".repeat(601))).toBeNull();
    const manipulado = btoa(JSON.stringify({
      i: "fr",
      r: "/privadas/secreto123",
      f: "https://evil.com/ruta?x=1",
      s: "correo@ejemplo.com",
      m: "valido",
    })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(decodificarProcedencia(manipulado)).toEqual({
      plataforma: "web",
      ruta: "/privadas",
      referente: "evil.com",
      utm_medium: "valido",
    });
  });

  it("urlVueltaAuth conserva next intacto y anade de", () => {
    const url = new URL(urlVueltaAuth("https://vennett.app", "/mias?tab=1", {
      plataforma: "web",
      idioma: "es",
      ruta: "/blog/hola",
      utm_source: "x",
    }));
    expect(url.pathname).toBe("/auth/callback");
    expect(url.searchParams.get("next")).toBe("/mias?tab=1");
    expect(decodificarProcedencia(url.searchParams.get("de"))).toEqual({
      plataforma: "web",
      idioma: "es",
      ruta: "/blog/hola",
      utm_source: "x",
    });
  });
});

describe("grafo de imports de la captura", () => {
  it("no importa la sesion de forma estatica y la carga solo al enviar", () => {
    const codigo = readFileSync(join(process.cwd(), "src/lib/liga/procedencia.ts"), "utf8");
    expect(codigo).not.toMatch(/from\s+["']\.\/supabase["']/);
    expect(codigo).not.toMatch(/from\s+["']@supabase\/supabase-js["']/);
    expect(codigo).toMatch(/import\(["']\.\/supabase["']\)/);
  });

  it("sin token explicito pide el token a la sesion solo al enviar", async () => {
    const valorToken = "jwt-sesion";
    vi.mocked(tokenSesion).mockResolvedValue({ token: valorToken, aal: "aal1", uid: "u1" });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    await expect(enviarProcedencia({ plataforma: "web", ruta: "/blog" })).resolves.toBeUndefined();
    expect(tokenSesion).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${valorToken}`);
  });
});

describe("enviarProcedencia", () => {
  it("envia POST /liga/yo/procedencia con keepalive y no lanza si falla la red", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("sin red"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(enviarProcedencia({ plataforma: "web", idioma: "es", ruta: "/liga" }, "jwt-123")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/liga\/yo\/procedencia$/);
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true);
    expect(init.headers.Authorization).toBe("Bearer jwt-123");
    expect(JSON.parse(init.body)).toEqual({ plataforma: "web", idioma: "es", ruta: "/liga" });
  });
});
