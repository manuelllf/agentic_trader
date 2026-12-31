import { describe, expect, it } from "vitest";
import { calculadoraPorClave } from "@/app/(liga)/calculadoras/catalogo";
import { PANTALLAS } from "@/app/(liga)/pantallas/catalogo";
import { HERRAMIENTAS_POR_ARTICULO, herramientasDe, slugsDeCalculadora, slugsDePantalla } from "./enlaces";

describe("enlaces entre artículos y herramientas", () => {
  it("todo artículo del mapa lleva a una herramienta que existe", () => {
    for (const [slug, { calculadora, pantalla }] of Object.entries(HERRAMIENTAS_POR_ARTICULO)) {
      expect(calculadora ?? pantalla, slug).toBeDefined();
      if (calculadora) expect(calculadoraPorClave(calculadora), slug).toBeDefined();
      if (pantalla) expect(PANTALLAS.some((p) => p.id === pantalla), slug).toBe(true);
    }
  });

  it("los enlaces de vuelta salen del mismo mapa", () => {
    expect(slugsDeCalculadora("fire")).toEqual(["regla-4-fire", "independencia-financiera-tasa-de-ahorro"]);
    expect(slugsDePantalla("software")).toEqual(["adobe-q4-fy26", "oracle-q2-fy27"]);
    expect(slugsDePantalla("salud")).toEqual([]);
  });

  it("un artículo sin herramienta, o con nombre de propiedad heredada, no enlaza nada", () => {
    expect(herramientasDe("no-existe")).toEqual({});
    expect(herramientasDe("constructor")).toEqual({});
  });
});
