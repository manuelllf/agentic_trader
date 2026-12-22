import { describe, expect, it } from "vitest";
import { siguientesOcultas } from "./borrado";

describe("siguientesOcultas", () => {
  it("mantiene oculta la fila borrada mientras el refresco aun la devuelve", () => {
    expect(siguientesOcultas(["item:AAPL"], ["item:AAPL"], ["item:AAPL"])).toEqual(["item:AAPL"]);
  });

  it("deja de ocultarla cuando el refresco ya no la devuelve", () => {
    expect(siguientesOcultas(["item:AAPL"], ["item:AAPL"], [])).toEqual([]);
  });

  it("no toca las ocultas aun pendientes de envio", () => {
    expect(siguientesOcultas(["item:AAPL"], [], [])).toEqual(["item:AAPL"]);
  });

  it("vuelve a mostrarla si el mismo elemento reaparece despues del borrado", () => {
    const trasRefresco = siguientesOcultas(["item:AAPL"], ["item:AAPL"], []);
    expect(siguientesOcultas(trasRefresco, [], ["item:AAPL"])).toEqual([]);
  });
});
