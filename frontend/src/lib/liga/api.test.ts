import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EVENTO_FALTA_AAL2, clasificacionConPropias, crearReceta, getClasificacion, getYo, guardarIdioma, llamar,
  getMercadoAmpliado, previsualizarSeleccion,
} from "./api";
import { exportarMisDatos } from "./cuenta";
import { fijar, obtener, precargar } from "./cache";
import { sesionCaducada, tokenSesion } from "./supabase";

vi.mock("./supabase", () => ({ tokenSesion: vi.fn(), sesionCaducada: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

it("el mercado precargado desde otra pantalla llega a Crear", async () => {
  vi.mocked(tokenSesion).mockResolvedValue({ uid: "u", token: "local", aal: "aal1" });
  const fetch = vi.fn().mockResolvedValue(new Response('{"n":5692}', { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  precargar("mercado-ampliado", getMercadoAmpliado);
  const plazo = new Promise((r) => { setTimeout(() => r("sin respuesta"), 200); });
  expect(await Promise.race([obtener("mercado-ampliado", getMercadoAmpliado), plazo])).toEqual({ n: 5692 });
  expect(fetch).toHaveBeenCalledOnce();
});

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

describe("falta_aal2 (E4)", () => {
  it("un 403 con el código falta_aal2 avisa a la guarda de sesión y conserva el mensaje", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    const fixture = JSON.parse(readFileSync(
      join(process.cwd(), "../packages/liga-contrato/falta-aal2-respuesta.json"), "utf8"),
    ) as { es: { status: number; headers: Record<string, string>; body: unknown } };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify(fixture.es.body), { status: fixture.es.status, headers: fixture.es.headers })));
    const eventos: string[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (e: Event) => { eventos.push(e.type); return true; },
      navigator: { onLine: true },
    });
    const resultado = await llamar("/liga/yo", {}, true);
    // El texto visible llega traducido y sin prefijo; el aviso salta por el campo `code`.
    expect(resultado).toBe("Falta el código de verificación en dos pasos.");
    expect(eventos).toEqual(["vennett:falta-aal2"]);
  });

  it("un 403 sin ese código no avisa", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      '{"detail":"No tienes permiso para acceder a este recurso con esta sesión."}', { status: 403 })));
    const eventos: string[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (e: Event) => { eventos.push(e.type); return true; },
      navigator: { onLine: true },
    });
    await llamar("/liga/mcp/cualquiera", {}, true);
    expect(eventos).toEqual([]);
  });
});


describe("fetchPrivado: un solo sitio para el aviso falta_aal2 (E4)", () => {
  // La respuesta se construye desde la fixture generada por app.main (es y en): ni el cuerpo
  // ni las cabeceras son de este test, son los que produce el servidor de verdad.
  const fixture = JSON.parse(
    readFileSync(join(process.cwd(), "../packages/liga-contrato/falta-aal2-respuesta.json"), "utf8"),
  ) as Record<"es" | "en", { status: number; headers: Record<string, string>; body: unknown }>;
  const respuestaReal = (idioma: "es" | "en") => new Response(
    JSON.stringify(fixture[idioma].body),
    { status: fixture[idioma].status, headers: fixture[idioma].headers },
  );

  function oirAvisos(on: () => void) {
    const avisos: string[] = [];
    const oir = () => { avisos.push("aviso"); on(); };
    vi.stubGlobal("window", new EventTarget());
    window.addEventListener(EVENTO_FALTA_AAL2, oir);
    return { avisos, soltar: () => window.removeEventListener(EVENTO_FALTA_AAL2, oir) };
  }

  it("guardarIdioma ante la respuesta real en español avisa una vez y devuelve el texto", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => respuestaReal("es")));
    const { avisos, soltar } = oirAvisos(() => {});
    const ahora = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(ahora + 60_000);
    try {
      const texto = await guardarIdioma("en", "original");
      expect(typeof texto).toBe("string");
      expect(avisos).toHaveLength(1);
      await guardarIdioma("en", "original");
      expect(avisos).toHaveLength(1); // deduplicado en la misma ventana
    } finally { soltar(); }
  });

  it("la respuesta real en inglés se reconoce igual por el código, sin mirar el texto", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => respuestaReal("en")));
    const { avisos, soltar } = oirAvisos(() => {});
    const ahora = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(ahora + 120_000);
    try {
      await guardarIdioma("en", "original");
      expect(avisos).toHaveLength(1);
    } finally { soltar(); }
  });

  it("un detalle con el prefijo antiguo pero sin campo code ya no dispara el aviso", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ detail: "falta_aal2: Falta el código." }), { status: 403 })));
    const { avisos, soltar } = oirAvisos(() => {});
    const ahora = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(ahora + 180_000);
    try {
      await guardarIdioma("en", "original");
      expect(avisos).toHaveLength(0); // se decide por `code`, nunca por el texto
    } finally { soltar(); }
  });

  it("exportarMisDatos (fetch directo en cuenta.ts) también pasa por el mismo aviso", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => respuestaReal("es")));
    const { avisos, soltar } = oirAvisos(() => {});
    const ahora = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(ahora + 240_000);
    try {
      const r = await exportarMisDatos();
      expect("error" in r).toBe(true);
      expect(avisos).toHaveLength(1);
    } finally { soltar(); }
  });
});

describe("contrato de rendimiento con el servidor", () => {
  it("la previa con solo=elegidas pide la ruta recortada y sin ese modo pide la completa", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    const fetch = vi.fn().mockResolvedValue(new Response('{"elegidas":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const receta = { reglas: [], excluidas: [] } as never;
    await previsualizarSeleccion(receta, undefined, { soloElegidas: true });
    expect(String(fetch.mock.calls[0][0])).toContain("/liga/seleccion/preview?solo=elegidas");
    await previsualizarSeleccion(receta);
    expect(String(fetch.mock.calls[1][0])).toContain("/liga/seleccion/preview");
    expect(String(fetch.mock.calls[1][0])).not.toContain("solo=elegidas");
  });

  it("la clasificación con propias=true viaja en la dirección", async () => {
    vi.mocked(tokenSesion).mockResolvedValue({ uid: "original", token: "local", aal: "aal1" });
    const fetch = vi.fn().mockResolvedValue(new Response('{"filas":[],"mias":[]}', { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await getClasificacion({ propias: true });
    expect(String(fetch.mock.calls[0][0])).toContain("propias=true");
  });

  it("se reconoce la respuesta con propias por su marca o por traer filas propias", () => {
    const base = { filas: [], mias: [] } as never;
    expect(clasificacionConPropias(base)).toBe(false);
    expect(clasificacionConPropias({ filas: [], mias: [], propias: true } as never)).toBe(true);
    expect(clasificacionConPropias({ filas: [], mias: [{ posicion: 3 }] } as never)).toBe(true);
  });
});
