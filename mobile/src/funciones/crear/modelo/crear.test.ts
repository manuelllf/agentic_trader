import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ReglaConFrase } from "@/compartido/estrategia/frase";
import { accionAlCerrarEstudio, ajustarNEmpresas, opcionesNEmpresas } from "./cartera";
import { marcarFragmentos, normalizarRespuestaConvertir, planDePasos } from "./propuesta";
import type { Catalogo } from "./tipos";

const CATALOGO_PRUEBA: Catalogo = {
  version: 2,
  presets: {},
  estilos: [],
  sectores: { Technology: "Tecnología" },
  pesos: { claves: ["negocio", "precio", "deuda", "pronto"], etiquetas: {}, maximo: 50, paso: 5 },
  n_empresas: [3, 5, 7, 10],
  repartos: ["igual", "nota"],
  max_por_sector: 3,
  max_excluidas: 20,
  reglas: [
    {
      clave: "l_mag7",
      titulo: "7 magníficas",
      forma: "lista",
      suma: true,
      empresas: [
        { ticker: "AAPL", nombre: "Apple", disponible: true },
        { ticker: "MSFT", nombre: "Microsoft", disponible: true },
        { ticker: "NVDA", nombre: "Nvidia", disponible: true },
        { ticker: "TSLA", nombre: "Tesla", disponible: true },
      ],
      parametros: [],
    },
    {
      clave: "rentables",
      titulo: "Muy rentables",
      forma: "numero",
      parametros: [{ nombre: "p", etiqueta: "ROE", tipo: "numero", minimo: 0, maximo: 100, paso: 1, defecto: 15 }],
    },
    {
      clave: "dividendo",
      titulo: "Reparte dividendo",
      forma: "numero",
      parametros: [{ nombre: "p", etiqueta: "Dividendo", tipo: "numero", minimo: 0, maximo: 30, paso: 0.5, defecto: 2.5 }],
    },
  ],
};

describe("inicio de Crear en la app", () => {
  const fuente = readFileSync(new URL("../pantallas/PantallaCrear.tsx", import.meta.url).pathname, "utf8");

  it("pone el ejemplo de placeholder sin linea de ejemplo mientras no hay estrategias y sin foco en la guia", () => {
    expect(fuente).toMatch(/placeholderIdea = tieneEstrategias\.data === false \? t\("app_crear_ejemplo_texto"\) : t\("app_crear_placeholder"\)/);
    expect(fuente).not.toContain("outlineWidth");
    expect(fuente).not.toContain("outlineStyle");
    expect(fuente).not.toContain("outlineColor");
    expect(fuente).not.toContain("outlineOffset");
    expect(fuente).not.toContain("cr-guia-foco");
    expect(fuente).not.toContain("mostrarEjemplo");
    expect(fuente).not.toContain("styles.ejemplo");
    expect(fuente).not.toContain("focoEjemplo");
  });

  it("deja las tarjetas a altura natural y compacta la rejilla y la caja para caber sin scroll en 390x844", () => {
    expect(fuente).toMatch(/inicio: \{ gap: 6 \}/);
    expect(fuente).toMatch(/seccionCab: .*marginTop: 2/);
    expect(fuente).toMatch(/rejilla: .*gap: 8/);
    expect(fuente).toMatch(/tarjetaEstilo: \{[^}]*gap: 6[^}]*paddingVertical: 10/);
    expect(fuente).not.toMatch(/tarjetaEstilo: \{[^}]*height:/);
    expect(fuente).toMatch(/<CajaPalabras\s+compacta/);
  });
});

describe("marcarFragmentos", () => {
  it("marca fragmentos con tildes y distinta capitalización", () => {
    const res = marcarFragmentos("Las 7 magníficas sin Tesla, que ganen dinero", [
      "las 7 magnificas sin tesla",
      "ganen dinero",
    ]);
    expect(res).toEqual([
      { texto: "Las 7 magníficas sin Tesla", marcado: true },
      { texto: ", que ", marcado: false },
      { texto: "ganen dinero", marcado: true },
    ]);
  });

  it("fusiona fragmentos solapados sin duplicar ni perder caracteres", () => {
    const frase = "Empresas muy rentables y baratas";
    const res = marcarFragmentos(frase, ["muy rentables", "rentables y baratas"]);
    expect(res.map((s) => s.texto).join("")).toBe(frase);
    expect(res).toEqual([
      { texto: "Empresas ", marcado: false },
      { texto: "muy rentables y baratas", marcado: true },
    ]);
  });

  it("devuelve la frase intacta si no coincide ningún fragmento", () => {
    expect(marcarFragmentos("Solo empresas europeas", ["bancos", null, ""])).toEqual([
      { texto: "Solo empresas europeas", marcado: false },
    ]);
  });
});

describe("opcionesNEmpresas y ajustarNEmpresas", () => {
  const reglasCat = CATALOGO_PRUEBA.reglas as unknown as ReglaConFrase[];

  it("mantiene las opciones base con reglas normales", () => {
    const ops = opcionesNEmpresas([3, 5, 7, 10], [{ clave: "rentables", params: { p: 15 } }], reglasCat, 5);
    expect(ops).toEqual([3, 5, 7, 10]);
    expect(ajustarNEmpresas(5, [{ clave: "rentables", params: { p: 15 } }], reglasCat)).toBe(5);
  });

  it("recorta y añade el tamaño de lista cerrada cuando las reglas que suman son listas", () => {
    const reglas = [{ clave: "l_mag7", params: { empresas: ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META"] } }];
    expect(ajustarNEmpresas(5, reglas, reglasCat)).toBe(6);
    expect(opcionesNEmpresas([3, 5, 7, 10], reglas, reglasCat, 6)).toEqual([3, 5, 6]);
  });

  it("permite lista de 2 empresas", () => {
    const reglas = [{ clave: "l_mag7", params: { empresas: ["AAPL", "MSFT"] } }];
    expect(ajustarNEmpresas(5, reglas, reglasCat)).toBe(2);
    expect(opcionesNEmpresas([3, 5, 7, 10], reglas, reglasCat, 2)).toEqual([2]);
  });
});

describe("planDePasos", () => {
  it("incluye pasos de empresas y reglas con nombres reales", () => {
    const pasos = planDePasos(
      [
        { clave: "l_mag7", params: { empresas: ["AAPL", "NVDA"] }, fragmento: null, detalle: "", activa: true },
        { clave: "rentables", params: { p: 15 }, fragmento: null, detalle: "", activa: true },
      ],
      CATALOGO_PRUEBA,
      { AAPL: "Apple", NVDA: "Nvidia" },
    );
    expect(pasos.map((p) => p.tipo)).toEqual(["leyendo", "empresas", "reglas", "repasando", "contando"]);
    expect(pasos[1]?.items).toEqual(["Apple", "Nvidia"]);
    expect(pasos[2]?.items).toEqual(["Muy rentables"]);
  });

  it("omite el paso de empresas si solo hay reglas de filtro", () => {
    const pasos = planDePasos(
      [{ clave: "dividendo", params: { p: 3 }, fragmento: null, detalle: "", activa: true }],
      CATALOGO_PRUEBA,
    );
    expect(pasos.map((p) => p.tipo)).toEqual(["leyendo", "reglas", "repasando", "contando"]);
  });
});

describe("accionAlCerrarEstudio", () => {
  it("descarta si está editando", () => {
    expect(accionAlCerrarEstudio({ editando: true, numReglas: 3 })).toBe("descartar");
  });

  it("guarda como lista si es nueva y tiene reglas", () => {
    expect(accionAlCerrarEstudio({ editando: false, numReglas: 2 })).toBe("guardar_lista");
  });

  it("deja el borrador si es nueva y no tiene reglas", () => {
    expect(accionAlCerrarEstudio({ editando: false, numReglas: 0 })).toBe("dejar_borrador");
  });
});

describe("normalizarRespuestaConvertir", () => {
  it("normaliza la respuesta ampliada y la clásica sin romperse", () => {
    const ampliada = normalizarRespuestaConvertir(
      {
        propuesta: [{ clave: "rentables", params: { p: 20 }, fragmento: "rentables", detalle: "ROE 20 %" }],
        sin_aplicar: ["Inditex"],
        cumplen: 42,
        nombres: { AAPL: "Apple" },
        quedan: 9,
      },
      CATALOGO_PRUEBA,
    );
    expect(ampliada.items).toHaveLength(1);
    expect(ampliada.sinAplicar).toEqual(["Inditex"]);
    expect(ampliada.cumplen).toBe(42);
    expect(ampliada.quedan).toBe(9);

    const clasica = normalizarRespuestaConvertir(
      {
        reglas: [{ clave: "dividendo", params: { minimo: 3 } }],
        interpretacion: [
          { intencion: "dividendo", tipo: "exacta", motivo: "3 % o más" },
          { intencion: "europeas", tipo: "no_disponible", motivo: "Solo EE. UU." },
        ],
        quedan: 12,
      },
      CATALOGO_PRUEBA,
    );
    expect(clasica.items).toHaveLength(1);
    expect(clasica.items[0]?.detalle).toBe("3 % o más");
    expect(clasica.sinAplicar).toEqual(["europeas"]);
  });
});

// Sin arnés de render nativo en vitest: se comprueba el cableado en el código fuente.
describe("palabras dentro de Añadir regla y búsqueda ampliada", () => {
  const editor = readFileSync(new URL("../pantallas/Editor.tsx", import.meta.url).pathname, "utf8");
  const hoja = readFileSync(new URL("../hojas/HojaAnadir.tsx", import.meta.url).pathname, "utf8");

  it("Editor quita la caja inferior y abre la hoja de palabras desde HojaAnadir", () => {
    expect(editor).not.toContain("CajaPalabras");
    expect(editor).not.toContain("cr-mas-palabras");
    expect(editor).toMatch(/const abrirPalabras = \(frase: string\) => \{/);
    expect(editor).toMatch(/setMasTexto\(frase\);\s*setHojaAnadir\(false\);\s*setHojaPalabras\(true\);\s*propMas\.proponer\(frase\);/);
    expect(editor).toMatch(/<HojaAnadir[\s\S]*?alUsarPalabras=\{abrirPalabras\}[\s\S]*?quedan=\{propMas\.quedan\}[\s\S]*?enEstrategia=\{est\.editando\}/);
  });

  it("HojaAnadir tiene modos, caja de palabras y búsqueda por tokens con prefijo", () => {
    expect(hoja).toMatch(/alUsarPalabras: \(frase: string\) => void/);
    expect(hoja).toMatch(/quedan: number \| null/);
    expect(hoja).toMatch(/enEstrategia\?: boolean/);
    expect(hoja).toMatch(/useState<"buscar" \| "palabras">\("buscar"\)/);
    expect(hoja).toContain("app_crear_modo_buscar");
    expect(hoja).toContain("app_crear_modo_palabras");
    expect(hoja).toMatch(/modos: \{ flexDirection: "row", gap: 8 \}/);
    expect(hoja).toMatch(/modo: \{[^}]*minHeight: 44[^}]*borderRadius: 999/);
    expect(hoja).toMatch(/<CajaPalabras[\s\S]*?alEnviar=\{usarPalabras\}[\s\S]*?quedan=\{quedan\}[\s\S]*?enEstrategia=\{enEstrategia\}[\s\S]*?compacta/);
    expect(hoja).toMatch(/if \(!texto\.trim\(\)\) return;\s*cerrarTodo\(\);\s*alUsarPalabras\(texto\);/);
    expect(hoja).toContain("r.frase_parcial ?? \"\"");
    expect(hoja).toContain("r.ayuda ?? \"\"");
    expect(hoja).toMatch(/flatMap\(\(p\) => \[p\.etiqueta \?\? "", p\.nombre \?\? ""\]\)/);
    expect(hoja).toMatch(/flatMap\(\(e\) => \[e\.ticker \?\? "", e\.nombre \?\? ""\]\)/);
    expect(hoja).toContain("prefijoComun(p, token) >= 5");
    expect(hoja).toContain("tokens.every((tok) => coincide(texto, palabras, tok))");
    expect(hoja).toContain("if (tokens.some((tok) => titulo.startsWith(tok))) score += 3;");
    expect(hoja).toContain("if (tokens.some((tok) => titulo.includes(tok))) score += 2;");
    expect(hoja).toContain("if (tokens.some((tok) => grupo.includes(tok) || clave.includes(tok))) score += 1;");
    expect(hoja).toMatch(/setTimeout\(\(\) => setConsulta\(busca\), 150\)/);
  });
});
