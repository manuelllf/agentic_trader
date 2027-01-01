import { afterEach, describe, expect, it, vi } from "vitest";
import { probarIdeaPublica, TIMEOUT_IDEA_MS, type IdeaPublicaOut } from "./ideaPublica";

const OK_BODY: IdeaPublicaOut = {
  frase: "Empresas rentables",
  reglas: [{ clave: "rentables", titulo: "Muy rentables", detalle: "mín. 15 %", params: { roe_pct: 15 }, fragmento: "rentables" }],
  sin_aplicar: [],
  total: 5692,
  pasan: 120,
  elegidas: [{ ticker: "AAPL", nombre: "Apple Inc.", rango: 0, nota: 85.2 }],
  mapa: "f".repeat(1423),
};

describe("probarIdeaPublica", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("envía POST sin sesión con Accept-Language y devuelve resultado 200", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(OK_BODY), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    const res = await probarIdeaPublica({ frase: "Empresas rentables", turnstile: "tok-1" }, "en");
    expect(res).toEqual({ estado: "ok", datos: OK_BODY });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toMatch(/\/liga\/aprender\/portada\/idea$/);
    expect(init?.method).toBe("POST");
    expect(init?.cache).toBe("no-store");
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      "Accept-Language": "en",
    });
    expect(JSON.parse(String(init?.body))).toEqual({ frase: "Empresas rentables", turnstile: "tok-1" });
  });

  it("mapea 404, 429 y 503 idea_no_disponible a sin_cupo sin reintentos", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: { codigo: "demasiadas_peticiones" } }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: { codigo: "idea_no_disponible" } }), { status: 503 }));

    expect(await probarIdeaPublica({ frase: "abc", turnstile: "" }, "es")).toEqual({ estado: "sin_cupo", motivo: "no_existe" });
    expect(await probarIdeaPublica({ frase: "abc", turnstile: "" }, "es")).toEqual({ estado: "sin_cupo", motivo: "frecuencia" });
    expect(await probarIdeaPublica({ frase: "abc", turnstile: "" }, "es")).toEqual({ estado: "sin_cupo", motivo: "no_disponible" });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("mapea 503 genérico a error HTTP y 403 a captcha", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "boom" }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "invalid" }), { status: 403 }));

    expect(await probarIdeaPublica({ frase: "abc", turnstile: "t" }, "es")).toEqual({ estado: "error", motivo: "http", status: 503 });
    expect(await probarIdeaPublica({ frase: "abc", turnstile: "t" }, "es")).toEqual({ estado: "captcha" });
  });

  it("mapea error de red a error red", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await probarIdeaPublica({ frase: "abc", turnstile: "" }, "es")).toEqual({ estado: "error", motivo: "red" });
  });

  it("cancela al abortar la señal externa", async () => {
    const ctrl = new AbortController();
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => new Promise((_res, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    const promesa = probarIdeaPublica({ frase: "abc", turnstile: "" }, "es", ctrl.signal);
    ctrl.abort();
    expect(await promesa).toEqual({ estado: "cancelada" });
  });

  it("corta por timeout de 30 s", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => new Promise((_res, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    const promesa = probarIdeaPublica({ frase: "abc", turnstile: "" }, "es");
    await vi.advanceTimersByTimeAsync(TIMEOUT_IDEA_MS);
    expect(await promesa).toEqual({ estado: "error", motivo: "tiempo" });
  });
});
