// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claveSemilla, precargarFicha, precargarFichasEnIdle, sembrarFicha, type SemillaFicha } from "./ficha";
import { invalidar, obtener } from "./cache";

const api = vi.hoisted(() => ({ getFicha: vi.fn() }));
vi.mock("./api", () => ({ getFicha: api.getFicha }));

const escudo = { forma: "escudo" as const, dibujo: "liso" as const, color1: "#0B6E68", color2: null, iniciales: "ED" };
const semilla: SemillaFicha = {
  id: "e1", nombre: "Estrategia demo", escudo, autor: "demo", rentabilidad: 2.4, difSp: 1.4,
};

beforeEach(() => {
  api.getFicha.mockReset();
  api.getFicha.mockResolvedValue({ id: "e1" });
  invalidar(claveSemilla("e1"), "ficha:e1", "ficha:e2", "ficha:e3", "ficha:e4");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("semilla de ficha", () => {
  it("precargar con semilla deja el encabezado listo para pintar sin pedir nada más", async () => {
    precargarFicha("e1", semilla);
    const lector = vi.fn(async () => "red");
    await expect(obtener(claveSemilla("e1"), lector)).resolves.toEqual(semilla);
    expect(lector).not.toHaveBeenCalled();
    expect(api.getFicha).toHaveBeenCalledWith("e1", expect.any(AbortSignal));
  });

  it("sembrar sin nombre no guarda nada", async () => {
    sembrarFicha({ id: "e1" });
    const lector = vi.fn(async () => "red");
    await expect(obtener(claveSemilla("e1"), lector)).resolves.toBe("red");
    expect(lector).toHaveBeenCalledTimes(1);
  });
});

describe("precarga en idle", () => {
  it("lanza pocas fichas al quedar libre y se puede cancelar antes", async () => {
    vi.useFakeTimers();
    const cancelar = precargarFichasEnIdle([{ id: "e1" }, { id: "e2" }, { id: "e3" }, { id: "e4" }]);
    cancelar();
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.getFicha).not.toHaveBeenCalled();
  });

  it("respeta Ahorro de datos", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { ...navigator, connection: { saveData: true } });
    precargarFichasEnIdle([{ id: "e1" }]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.getFicha).not.toHaveBeenCalled();
  });

  it("sin cancelar, precarga como mucho tres al pasar el tiempo libre", async () => {
    vi.useFakeTimers();
    precargarFichasEnIdle([{ id: "e1" }, { id: "e2" }, { id: "e3" }, { id: "e4" }]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.getFicha).toHaveBeenCalledTimes(3);
  });
});
