import { afterEach, describe, expect, it, vi } from "vitest";
import { empresaPorRango, idRegla, leerPortadaDemo, normalizarPortada, estilosDePortada, ORDEN_ESTILOS, type CincoDemo, type PortadaDemo } from "./portada";
import {
  CLAVE_RECETA_PORTADA,
  VIGENCIA_RECETA_PORTADA_MS,
  guardarRecetaPortada,
  tomarRecetaPortada,
  verRecetaPortada,
  type RecetaPortada,
} from "./ideaPortada";

function almacen(): Storage {
  const datos = new Map<string, string>();
  return {
    get length() { return datos.size; }, clear: () => datos.clear(), key: () => null,
    getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => { datos.set(k, v); }, removeItem: (k) => { datos.delete(k); },
  };
}

describe("reglas de la portada", () => {
  it.each([
    [{ clave: "rentables", params: { roe_pct: 15 } }, "roe15"],
    [{ clave: "tamano", params: { desde: 10000, hasta: 5000000 } }, "grande"],
    [{ clave: "tamano", params: { desde: 300, hasta: 2000 } }, "pequena"],
    [{ clave: "tamano", params: { desde: 50, hasta: 300 } }, null],
    [{ clave: "caja_neta", params: {} }, "caja"],
    [{ clave: "castigadas_pct", params: { p: 30 } }, "caida30"],
    [{ clave: "inventada", params: {} }, null],
  ])("%o se lee como %s", (regla, id) => {
    expect(idRegla({ ...regla, detalle: "" })).toBe(id);
  });

  it("las cifras de la semana llegan como texto decimal y se pasan a número", () => {
    const crudo = { semana: { dia_inicio: "2026-11-16", dia_fin: "2026-11-20", sp: "-8.6000",
      casa: [{ casa: "alpha", rentabilidad: "-10.2000", dif_sp: "-1.6000", puntos: 0 }] } } as unknown as PortadaDemo;
    const { semana } = normalizarPortada(crudo);
    expect(semana!.sp).toBe(-8.6);
    expect(semana!.casa[0]).toMatchObject({ rentabilidad: -10.2, dif_sp: -1.6 });
  });

  it("conserva elegidas (hasta 10) y cae a cinco si falta el campo", () => {
    const lista: CincoDemo[] = Array.from({ length: 10 }, (_, i) => ({
      ticker: `E${i}`, nombre: `Empresa ${i}`, rango: i, nota: 90 - i,
    }));
    const crudo = {
      estilos: {
        calidad: { pasan: 20, mapa: "ff", cinco: lista.slice(0, 5), elegidas: lista, reglas: [] },
        dividendo: { pasan: 12, mapa: "f0", cinco: lista.slice(0, 5), reglas: [] },
      },
      semana: null,
    } as unknown as PortadaDemo;
    const norm = normalizarPortada(crudo);
    expect(norm.estilos.calidad.elegidas).toHaveLength(10);
    expect(norm.estilos.calidad.cinco).toHaveLength(5);
    expect(norm.estilos.calidad.elegidas?.[9].ticker).toBe("E9");
    expect(norm.estilos.dividendo.elegidas).toEqual(lista.slice(0, 5));
  });
});

describe("rutas de la API", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  // El router de la liga monta /aprender bajo /liga: sin el prefijo, la demo no salía en producción.
  it("la demo y la empresa se piden bajo /liga/aprender", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    await leerPortadaDemo("en");
    await empresaPorRango(14);
    const rutas = fetchMock.mock.calls.map(([url]) => new URL(String(url)));
    expect(rutas.map((u) => u.pathname)).toEqual(["/liga/aprender/portada", "/liga/aprender/portada/empresa/14"]);
    expect(rutas[0].searchParams.get("idioma")).toBe("en");
  });

  it("leerPortadaDemo devuelve elegidas por estilo", async () => {
    const cinco: CincoDemo[] = [{ ticker: "AAPL", nombre: "Apple", rango: 0, nota: 88.5 }];
    const elegidas: CincoDemo[] = [...cinco, { ticker: "MSFT", nombre: "Microsoft", rango: 1, nota: 85.0 }];
    const cuerpo = {
      foto_id: 1, notas_del: null, total: 2, anillos: [], semana: null,
      estilos: Object.fromEntries(ORDEN_ESTILOS.map((k) => [k, { pasan: 2, mapa: "c", cinco, elegidas, reglas: [] }])),
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status: 200 })));
    const datos = await leerPortadaDemo("es");
    expect(datos).not.toBeNull();
    expect(datos!.estilos.calidad.elegidas).toEqual(elegidas);
    expect(datos!.estilos.calidad.cinco).toEqual(cinco);
  });
});

describe("estilos que el servidor aún no conoce", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("la portada sale sin el estilo que falta, no sin demo", async () => {
    const estilos = Object.fromEntries(ORDEN_ESTILOS.filter((k) => k !== "defensivas")
      .map((k) => [k, { pasan: 2, mapa: "c", cinco: [], elegidas: [], reglas: [] }]));
    const cuerpo = { foto_id: 1, notas_del: null, total: 2, anillos: [], semana: null, estilos };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status: 200 })));
    const datos = await leerPortadaDemo("es");
    expect(datos).not.toBeNull();
    expect(estilosDePortada(datos)).toEqual(ORDEN_ESTILOS.filter((k) => k !== "defensivas"));
  });
});

describe("receta de la portada", () => {
  const recetaBase: RecetaPortada = {
    idea: "  Empresas rentables y con poca deuda  ",
    reglas: [
      { clave: "rentables", params: { roe_pct: 15 } },
      { clave: "deuda", params: { anios: 2 } },
    ],
    pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 },
    n_empresas: 7,
    reparto: "igual",
    max_por_sector: 2,
    resumen: { reglas: 2, empresas: 7 },
  };

  it("ida y vuelta: guardar, ver sin consumir, tomar una vez y ya no está", () => {
    const s = almacen();
    const ahora = 1_700_000_000_000;
    guardarRecetaPortada(recetaBase, s, ahora);
    const vista = verRecetaPortada(s, ahora);
    expect(vista).toEqual({
      ...recetaBase,
      idea: "Empresas rentables y con poca deuda",
    });
    expect(verRecetaPortada(s, ahora)).toEqual(vista);
    expect(tomarRecetaPortada(s, ahora)).toEqual(vista);
    expect(verRecetaPortada(s, ahora)).toBeNull();
    expect(tomarRecetaPortada(s, ahora)).toBeNull();
  });

  it("admite params de lista de sectores (string[]) y estilo opcional", () => {
    const s = almacen();
    const ahora = 1_700_000_000_000;
    const receta: RecetaPortada = {
      idea: "",
      estilo: "defensivas",
      reglas: [{ clave: "solo_sectores", params: { sectores: ["Healthcare", "Utilities"] } }],
      pesos: { negocio: 35, precio: 20, deuda: 35, pronto: 10, pregunta: 0 },
      n_empresas: 5,
      reparto: "igual",
      max_por_sector: 2,
      resumen: { reglas: 1, empresas: 5 },
    };
    guardarRecetaPortada(receta, s, ahora);
    expect(verRecetaPortada(s, ahora)).toEqual(receta);
  });

  it("caduca a las 24 h: 24 h menos 1 min vale, 24 h más 1 min se descarta", () => {
    const s = almacen();
    const inicio = 1_700_000_000_000;
    guardarRecetaPortada(recetaBase, s, inicio);
    expect(verRecetaPortada(s, inicio + VIGENCIA_RECETA_PORTADA_MS - 60_000)).not.toBeNull();
    expect(verRecetaPortada(s, inicio + VIGENCIA_RECETA_PORTADA_MS + 60_000)).toBeNull();
    expect(s.getItem(CLAVE_RECETA_PORTADA)).toBeNull();
  });

  it("descarta JSON corrupto, tipos erróneos o tamaños fuera del catálogo sin romper", () => {
    const s = almacen();
    const ahora = 1_700_000_000_000;

    s.setItem(CLAVE_RECETA_PORTADA, "{no es json");
    expect(verRecetaPortada(s, ahora)).toBeNull();
    expect(s.getItem(CLAVE_RECETA_PORTADA)).toBeNull();

    s.setItem(CLAVE_RECETA_PORTADA, JSON.stringify({
      guardadaEn: ahora,
      receta: { ...recetaBase, n_empresas: 99 },
    }));
    expect(verRecetaPortada(s, ahora)).toBeNull();

    s.setItem(CLAVE_RECETA_PORTADA, JSON.stringify({
      guardadaEn: ahora,
      receta: { ...recetaBase, reparto: "aleatorio" },
    }));
    expect(verRecetaPortada(s, ahora)).toBeNull();

    s.setItem(CLAVE_RECETA_PORTADA, JSON.stringify({
      guardadaEn: ahora,
      receta: { ...recetaBase, max_por_sector: 15 },
    }));
    expect(verRecetaPortada(s, ahora)).toBeNull();

    s.setItem(CLAVE_RECETA_PORTADA, JSON.stringify({
      guardadaEn: ahora,
      receta: { ...recetaBase, pesos: { negocio: 23, precio: 25, deuda: 25, pronto: 25, pregunta: 0 } },
    }));
    expect(verRecetaPortada(s, ahora)).toBeNull();

    s.setItem(CLAVE_RECETA_PORTADA, JSON.stringify({
      guardadaEn: ahora,
      receta: { ...recetaBase, pesos: { negocio: 25 } },
    }));
    expect(verRecetaPortada(s, ahora)).toBeNull();
  });

  it("descarta claves de regla desconocidas cuando se pasa el catálogo válido", () => {
    const s = almacen();
    const ahora = 1_700_000_000_000;
    const receta: RecetaPortada = {
      ...recetaBase,
      reglas: [
        { clave: "rentables", params: { roe_pct: 15 } },
        { clave: "inventada", params: {} },
      ],
    };
    guardarRecetaPortada(receta, s, ahora);
    const filtrada = verRecetaPortada(s, ahora, new Set(["rentables", "deuda"]));
    expect(filtrada?.reglas).toEqual([{ clave: "rentables", params: { roe_pct: 15 } }]);
    const ninguna = verRecetaPortada(s, ahora, new Set(["otra"]));
    expect(ninguna?.reglas).toEqual([]);
  });

  it("descarta reglas con forma inválida o clave con caracteres no válidos", () => {
    const s = almacen();
    const ahora = 1_700_000_000_000;
    s.setItem(CLAVE_RECETA_PORTADA, JSON.stringify({
      guardadaEn: ahora,
      receta: { ...recetaBase, reglas: [{ clave: "DROP TABLE", params: {} }] },
    }));
    expect(verRecetaPortada(s, ahora)).toBeNull();
  });

  it("sin almacenamiento o si falla no rompe nada", () => {
    expect(() => guardarRecetaPortada(recetaBase, null)).not.toThrow();
    expect(verRecetaPortada(null)).toBeNull();
    expect(tomarRecetaPortada(null)).toBeNull();

    const roto: Storage = {
      get length() { return 0; },
      clear: () => { throw new Error("quota"); },
      key: () => null,
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("quota"); },
      removeItem: () => { throw new Error("blocked"); },
    };
    expect(() => guardarRecetaPortada(recetaBase, roto)).not.toThrow();
    expect(verRecetaPortada(roto)).toBeNull();
    expect(tomarRecetaPortada(roto)).toBeNull();
  });
});
