// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLAVE_GUIA_CREAR,
  estadoInicialGuia,
  finalizarGuia,
  guardarGuia,
  guiaVisible,
  leerGuia,
  marcarPaso,
  omitirGuia,
  textoGuia,
} from "./guia";

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("guia de Crear", () => {
  it("arranca sin hechos, sin omitir y tolera JSON inválido o desconocido", () => {
    expect(CLAVE_GUIA_CREAR).toBe("vennett-guia-crear-v2");
    expect(estadoInicialGuia(null)).toEqual({ hechos: [], omitida: false });
    expect(estadoInicialGuia("{roto")).toEqual({ hechos: [], omitida: false });
    expect(estadoInicialGuia(JSON.stringify({ hechos: ["otro", "paso_regla", "paso_regla"], omitida: "no" })))
      .toEqual({ hechos: ["paso_regla"], omitida: false });
    expect(estadoInicialGuia(JSON.stringify({ hechos: ["paso_ejemplo"], omitida: true })))
      .toEqual({ hechos: ["paso_ejemplo"], omitida: true });
  });

  it("muestra cada paso hasta hacerlo u omitir la guía", () => {
    const inicial = estadoInicialGuia(null);
    expect(guiaVisible(inicial, "paso_regla", true)).toBe(true);
    expect(guiaVisible(inicial, "paso_regla", false)).toBe(false);

    const conRegla = marcarPaso(inicial, "paso_regla");
    expect(conRegla.hechos).toEqual(["paso_regla"]);
    expect(guiaVisible(conRegla, "paso_regla", true)).toBe(false);
    expect(guiaVisible(conRegla, "paso_elige", true)).toBe(true);
    expect(marcarPaso(conRegla, "paso_regla")).toBe(conRegla);

    const omitida = omitirGuia(conRegla);
    expect(omitida).toEqual({ hechos: ["paso_regla"], omitida: true });
    expect(guiaVisible(omitida, "paso_elige", true)).toBe(false);
    expect(omitirGuia(omitida)).toBe(omitida);
  });

  it("finalizar marca paso_firmar y cierra la guía", () => {
    const estado = finalizarGuia(marcarPaso(estadoInicialGuia(null), "paso_cartera"));
    expect(estado).toEqual({ hechos: ["paso_cartera", "paso_firmar"], omitida: true });
    expect(guiaVisible(estado, "paso_firmar", true)).toBe(false);
  });

  it("persiste JSON {hechos, omitida} en localStorage y tolera que falle", () => {
    expect(leerGuia()).toEqual({ hechos: [], omitida: false });
    const estado = marcarPaso(estadoInicialGuia(null), "paso_ejemplo");
    guardarGuia(estado);
    expect(JSON.parse(localStorage.getItem(CLAVE_GUIA_CREAR)!)).toEqual({ hechos: ["paso_ejemplo"], omitida: false });
    expect(leerGuia()).toEqual(estado);
    expect(textoGuia(estado)).toBe(JSON.stringify({ hechos: ["paso_ejemplo"], omitida: false }));

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("sin acceso"); });
    expect(leerGuia()).toEqual({ hechos: [], omitida: false });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("sin acceso"); });
    expect(() => guardarGuia(estado)).not.toThrow();
  });
});
