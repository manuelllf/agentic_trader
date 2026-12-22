import { describe, expect, it } from "vitest";
import { debeMontar, ligasEnVentana, paginaSeguraDe } from "./ventana";

const diez = Array.from({ length: 10 }, (_, i) => `liga-${i}`);

describe("ventana de Privadas", () => {
  it("con 10 ligas solo pide la activa y la siguiente: 5 peticiones con lista, cuenta y avisos", () => {
    expect(ligasEnVentana(diez, 0)).toEqual(["liga-0", "liga-1"]);
    // Antes: un detalle por liga, 10 + 3 = 13 peticiones al abrir.
    expect(ligasEnVentana(diez, 0).length + 3).toBe(5);
    expect(ligasEnVentana(diez, 9)).toEqual(["liga-9"]);
  });

  it("el enlace directo a la séptima pide esa y la siguiente", () => {
    expect(ligasEnVentana(diez, 6)).toEqual(["liga-6", "liga-7"]);
  });

  it("en «Otra liga» no pide ningún detalle y sin ligas tampoco", () => {
    expect(ligasEnVentana(diez, 10)).toEqual([]);
    expect(ligasEnVentana([], 0)).toEqual([]);
  });

  it("al borrar o salir cambia el total y la página se sujeta a la última válida", () => {
    expect(paginaSeguraDe(4, 3)).toBe(2);
    expect(paginaSeguraDe(0, 1)).toBe(0);
    expect(paginaSeguraDe(7, 11)).toBe(7);
  });

  it("monta activa, siguiente y ya cargadas; al volver atrás lo ya cargado sigue", () => {
    expect(debeMontar(3, 3, false)).toBe(true);
    expect(debeMontar(4, 3, false)).toBe(true);
    expect(debeMontar(5, 3, false)).toBe(false);
    expect(debeMontar(2, 3, true)).toBe(true);
    expect(debeMontar(2, 3, false)).toBe(false);
  });
});
