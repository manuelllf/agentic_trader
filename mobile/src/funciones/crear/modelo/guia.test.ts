import { describe, expect, it } from "vitest";
import {
  CLAVE_GUIA_CREAR,
  estadoInicialGuia,
  finalizarGuia,
  guiaVisible,
  marcarPaso,
  omitirGuia,
  textoGuia,
} from "./guia";

describe("guia de Crear", () => {
  it("usa la clave compartida y arranca sin hechos, sin omitir", () => {
    expect(CLAVE_GUIA_CREAR).toBe("vennett-guia-crear-v2");
    expect(estadoInicialGuia(null)).toEqual({ hechos: [], omitida: false });
  });

  it("tolera JSON inválido y filtra pasos desconocidos o repetidos", () => {
    expect(estadoInicialGuia("{roto")).toEqual({ hechos: [], omitida: false });
    expect(estadoInicialGuia("null")).toEqual({ hechos: [], omitida: false });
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

  it("serializa exactamente {hechos, omitida}", () => {
    const estado = marcarPaso(estadoInicialGuia(null), "paso_ejemplo");
    expect(JSON.parse(textoGuia(estado))).toEqual({ hechos: ["paso_ejemplo"], omitida: false });
  });
});
