import { describe, expect, it } from "vitest";
import { calculadoraPorClave } from "@/app/(liga)/calculadoras/catalogo";
import { PANTALLAS } from "@/app/(liga)/pantallas/catalogo";
import { HERRAMIENTAS_POR_ARTICULO, herramientasDe, slugsDeCalculadora, slugsDePantalla } from "./enlaces";

describe("enlaces entre artículos y herramientas", () => {
  it("todo artículo del mapa lleva a una herramienta que existe", () => {
    for (const [slug, { calculadoras, pantalla }] of Object.entries(HERRAMIENTAS_POR_ARTICULO)) {
      expect(calculadoras?.length ?? pantalla, slug).toBeDefined();
      for (const calculadora of calculadoras ?? []) expect(calculadoraPorClave(calculadora), slug).toBeDefined();
      if (pantalla) expect(PANTALLAS.some((p) => p.id === pantalla), slug).toBe(true);
    }
  });

  it("los dos artículos añadidos enlazan su calculadora primero y la de comisiones después", () => {
    expect(herramientasDe("interes-compuesto-duplicar-dinero").calculadoras).toEqual(["interes", "comisiones"]);
    expect(herramientasDe("rentabilidad-anual-buena").calculadoras).toEqual(["rentabilidad", "comisiones"]);
  });

  it("la vuelta desde comisiones lista sus dos artículos primero en ese orden", () => {
    expect(slugsDeCalculadora("comisiones")).toEqual([
      "comisiones-fondos-importan",
      "gestion-activa-aritmetica-sharpe",
      "rentabilidad-anual-buena",
      "interes-compuesto-duplicar-dinero",
    ]);
  });

  it("los enlaces de vuelta salen del mismo mapa", () => {
    expect(slugsDeCalculadora("fire")).toEqual(["regla-4-fire", "independencia-financiera-tasa-de-ahorro"]);
    expect(slugsDePantalla("software")).toEqual(["oracle-q2-fy27", "adobe-q4-fy26"]);
    expect(slugsDePantalla("salud")).toEqual([]);
  });

  it("un artículo sin herramienta, o con nombre de propiedad heredada, no enlaza nada", () => {
    expect(herramientasDe("no-existe")).toEqual({});
    expect(herramientasDe("constructor")).toEqual({});
  });
});
