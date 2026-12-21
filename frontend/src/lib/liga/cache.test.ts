import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clavePreviewHoy, estaVencida, fijar, haFallado, invalidar, limpiarPrivado, obtener } from "./cache";

describe("caché de la liga", () => {
  beforeEach(() => invalidar("k"));

  it("cambiar de cuenta olvida el seguimiento de todas las fichas", async () => {
    fijar("seguimiento:estrategia", { usuario: "anterior" });
    limpiarPrivado();
    expect(await obtener("seguimiento:estrategia", async () => ({ usuario: "actual" })))
      .toEqual({ usuario: "actual" });
  });

  it("cambiar de cuenta olvida el premio propio", async () => {
    fijar("premio-yo", { optas: true });
    limpiarPrivado();
    expect(await obtener("premio-yo", async () => ({ optas: false }))).toEqual({ optas: false });
  });

  it("cambiar de cuenta olvida ventana, borrador, estrategia y clasificación", async () => {
    for (const clave of ["ventana", "borrador:nueva", "estrategia:e1", "clasificacion:alias"]) {
      fijar(clave, "anterior");
      limpiarPrivado();
      expect(await obtener(clave, async () => "actual")).toBe("actual");
    }
  });

  it("un fallo no se guarda como dato y se puede reintentar", async () => {
    await expect(obtener("k", () => Promise.reject(new Error("red")))).rejects.toThrow("red");
    expect(haFallado("k")).toBe(true);

    expect(await obtener("k", () => Promise.resolve("bien"))).toBe("bien");
    expect(haFallado("k")).toBe(false);
  });

  it("invalidar olvida el fallo", async () => {
    await obtener("k", () => Promise.reject(new Error("red"))).catch(() => {});
    invalidar("k");
    expect(haFallado("k")).toBe(false);
  });

  it("una respuesta anterior a la invalidación no pisa la nueva", async () => {
    let resolver!: (value: { saldo: number }) => void;
    const anterior = obtener("k", () => new Promise<{ saldo: number }>((r) => { resolver = r; }));
    await Promise.resolve();
    invalidar("k");
    await obtener("k", async () => ({ saldo: 10 }));
    resolver({ saldo: 100 });
    await anterior;
    expect(await obtener("k", async () => ({ saldo: -1 }))).toEqual({ saldo: 10 });
  });

  it("una petición pendiente no deshace un dato recibido de una mutación", async () => {
    let resolver!: (value: number) => void;
    const anterior = obtener("k", () => new Promise<number>((r) => { resolver = r; }));
    await Promise.resolve();
    fijar("k", 7);
    resolver(3);
    await anterior;
    expect(await obtener("k", async () => 0)).toBe(7);
  });

  it("dentro de la ventana no repite la lectura y vencida sí", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
    const lector = vi.fn(async () => "dato");
    fijar("ventana", "dato");
    expect(estaVencida("ventana")).toBe(false);
    await obtener("ventana", lector);
    expect(lector).not.toHaveBeenCalled();
    vi.setSystemTime(new Date("2026-12-21T15:02:00Z"));
    expect(estaVencida("ventana")).toBe(true);
    await obtener("ventana", lector);
    expect(lector).toHaveBeenCalledTimes(1);
  });

  it("invalidar fuerza la lectura aunque la ventana no haya vencido", async () => {
    const lector = vi.fn(async () => "nuevo");
    fijar("ventana", "viejo");
    invalidar("ventana");
    expect(await obtener("ventana", lector)).toBe("nuevo");
    expect(lector).toHaveBeenCalledTimes(1);
  });

  afterEach(() => vi.useRealTimers());

  it("la clave de la previa lleva receta y día de Nueva York", () => {
    const antes = clavePreviewHoy("e1", "r1", new Date("2026-01-15T04:30:00Z"));
    const mismoDia = clavePreviewHoy("e1", "r1", new Date("2026-01-14T20:00:00Z"));
    const alDiaSiguiente = clavePreviewHoy("e1", "r1", new Date("2026-01-15T05:30:00Z"));
    expect(antes).toBe("preview-hoy:e1:r1:2026-01-14");
    expect(mismoDia).toBe(antes);
    expect(alDiaSiguiente).toBe("preview-hoy:e1:r1:2026-01-15");
  });

  it("null es un dato válido (sin perfil) y no cuenta como fallo", async () => {
    expect(await obtener("k", () => Promise.resolve(null))).toBeNull();
    expect(haFallado("k")).toBe(false);
    fijar("k", "otro");
    expect(await obtener("k", () => Promise.reject(new Error("no se llama")))).toBe("otro");
  });
});
