// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidar, obtener } from "./cache";

const llamarMock = vi.fn();
vi.mock("./api", () => ({ llamar: (...args: unknown[]) => llamarMock(...args) }));

import { sembrarPantalla } from "./pantalla";

beforeEach(() => {
  llamarMock.mockReset();
  invalidar("portada");
  delete (window as unknown as { __vennettPantalla?: unknown }).__vennettPantalla;
  window.history.replaceState(null, "", "/liga");
});

afterEach(() => { vi.clearAllMocks(); });

describe("sembrarPantalla", () => {
  it("adopta la petición lanzada antes de hidratar y siembra sus claves", async () => {
    (window as unknown as { __vennettPantalla?: unknown }).__vennettPantalla = {
      pantalla: "liga",
      promesa: Promise.resolve({ portada: { temporada: { id: 7 } } }),
    };
    sembrarPantalla("liga");
    await Promise.resolve();
    const lector = vi.fn(async () => "red");
    expect(await obtener("portada", lector)).toEqual({ temporada: { id: 7 } });
    expect(llamarMock).not.toHaveBeenCalled();
  });

  it("con servidor viejo (error en texto) no siembra nada y no rompe", async () => {
    llamarMock.mockResolvedValue("Sin conexión");
    sembrarPantalla("mias");
    await Promise.resolve();
    const lector = vi.fn(async () => "de-red");
    expect(await obtener("portada", lector)).toBe("de-red");
    expect(llamarMock).toHaveBeenCalledWith("/liga/pantalla/mias");
  });

  it("el modelo de seguimiento siembra su clave real, sin tocar la red", async () => {
    (window as unknown as { __vennettPantalla?: unknown }).__vennettPantalla = {
      pantalla: "seguimiento",
      promesa: Promise.resolve({ resumen: { total: 3 } }),
    };
    sembrarPantalla("seguimiento");
    await Promise.resolve();
    const lector = vi.fn(async () => "red");
    expect(await obtener("seguimiento:resumen", lector)).toEqual({ total: 3 });
    expect(llamarMock).not.toHaveBeenCalled();
  });

  it("una parte con error no se siembra y el detalle de privadas sí", async () => {
    (window as unknown as { __vennettPantalla?: unknown }).__vennettPantalla = {
      pantalla: "privadas",
      promesa: Promise.resolve({
        yo: { alias: "demo" },
        ligas: { error: true, codigo: "500", mensaje: "x" },
        detalle: { id: "l1", nombre: "Los del norte" },
      }),
    };
    sembrarPantalla("privadas");
    await Promise.resolve();
    const lector = vi.fn(async () => "red");
    expect(await obtener("mis-ligas", lector)).toBe("red");
    expect(await obtener("liga:l1", lector)).toEqual({ id: "l1", nombre: "Los del norte" });
    expect(await obtener("yo", lector)).toEqual({ alias: "demo" });
  });

  it("una sola petición por pantalla aunque se llame dos veces", async () => {
    llamarMock.mockResolvedValue({ yo: { id: "u1" } });
    sembrarPantalla("cuenta");
    sembrarPantalla("cuenta");
    await Promise.resolve();
    expect(llamarMock).toHaveBeenCalledTimes(1);
  });
});
