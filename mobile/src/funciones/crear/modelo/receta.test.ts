import { describe, expect, it } from "vitest";
import { fraseReglas, posicionHistograma, valorRegla } from "./receta";
import type { Catalogo, ReglaCatalogo } from "./tipos";

const catalogoEjemplo: Catalogo = {
  version: 1,
  reglas: [
    { clave: "barata", titulo: "PER", parametros: [{ nombre: "maximo", etiqueta: "PER", tipo: "numero", defecto: 20, minimo: 5, maximo: 60, paso: 1 }] },
    { clave: "dividendo", titulo: "Dividendo", parametros: [{ nombre: "minimo", etiqueta: "Div", tipo: "numero", defecto: 3, minimo: 0, maximo: 10, paso: 0.5 }] },
  ],
  sectores: {},
  pesos: { claves: ["negocio"], etiquetas: { negocio: "Negocio" }, maximo: 50, paso: 5 },
  presets: {},
  estilos: [],
  n_empresas: [10],
  repartos: ["igual"],
  max_por_sector: 3,
  max_excluidas: 5,
};

const t = (clave: string, valores?: Record<string, string | number>) => {
  if (clave === "builder_no_rules_all_pass") return "Sin reglas.";
  if (clave === "builder_regla_maximo") return `máx. ${valores?.valor}`;
  if (clave === "builder_regla_minimo") return `mín. ${valores?.valor}`;
  return clave;
};

describe("receta helpers", () => {
  it("normaliza posicionHistograma en lineal y logarítmica", () => {
    expect(posicionHistograma(50, 0, 100)).toBeCloseTo(0.5, 5);
    expect(posicionHistograma(-10, 0, 100)).toBe(0);
    expect(posicionHistograma(200, 0, 100)).toBe(1);
    expect(posicionHistograma(1000, 100, 10000, true)).toBeCloseTo(0.5, 5);
  });

  it("tamano escribe $M en ingles y conserva M$ en espanol en las tres ramas", () => {
    const def: ReglaCatalogo = {
      clave: "tamano",
      titulo: "Tamano",
      forma: "tamano",
      parametros: [
        { nombre: "desde", etiqueta: "Desde", tipo: "numero", minimo: 0, maximo: null, paso: null, defecto: 300, valores: [0, 300, 500] },
        { nombre: "hasta", etiqueta: "Hasta", tipo: "numero", minimo: null, maximo: null, paso: null, defecto: 2000, valores: [100, 2000, 5000000] },
      ],
    };
    const tEn = (clave: string, valores?: Record<string, string | number>) => {
      if (clave === "builder_regla_rango") return `$${valores?.desde}M to $${valores?.hasta}M`;
      if (clave === "builder_regla_minimo") return `min. ${valores?.valor}`;
      if (clave === "builder_regla_maximo") return `max. ${valores?.valor}`;
      return clave;
    };
    const tEs = (clave: string, valores?: Record<string, string | number>) => {
      if (clave === "builder_regla_rango") return `${valores?.desde} a ${valores?.hasta} M$`;
      if (clave === "builder_regla_minimo") return `mín. ${valores?.valor}`;
      if (clave === "builder_regla_maximo") return `máx. ${valores?.valor}`;
      return clave;
    };
    expect(valorRegla(def, { clave: "tamano", params: { desde: 300, hasta: 2000 } }, {}, tEn, "en")).toBe("$300M to $2000M");
    expect(valorRegla(def, { clave: "tamano", params: { desde: 300, hasta: 5000000 } }, {}, tEn, "en")).toBe("min. $300M");
    expect(valorRegla(def, { clave: "tamano", params: { desde: 0, hasta: 2000 } }, {}, tEn, "en")).toBe("max. $2000M");
    expect(valorRegla(def, { clave: "tamano", params: { desde: 300, hasta: 2000 } }, {}, tEs, "es")).toBe("300 a 2000 M$");
    expect(valorRegla(def, { clave: "tamano", params: { desde: 300, hasta: 5000000 } }, {}, tEs, "es")).toBe("mín. 300 M$");
    expect(valorRegla(def, { clave: "tamano", params: { desde: 0, hasta: 2000 } }, {}, tEs, "es")).toBe("máx. 2000 M$");
  });

  it("genera fraseReglas determinista con las reglas activas", () => {
    expect(fraseReglas([], catalogoEjemplo, t, "es")).toBe("Sin reglas.");
    const frase = fraseReglas(
      [
        { clave: "barata", params: { maximo: 20 } },
        { clave: "dividendo", params: { minimo: 3 } },
      ],
      catalogoEjemplo,
      t,
      "es",
    );
    expect(frase).toBe("PER (máx. 20) · Dividendo (mín. 3 %)");
  });
});
