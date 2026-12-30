import { afterEach, describe, expect, it, vi } from "vitest";
import { empresaPorRango, idRegla, leerPortadaDemo, normalizarPortada, estilosDePortada, ORDEN_ESTILOS, type CincoDemo, type PortadaDemo } from "./portada";
import { guardarIdeaPortada, tomarIdeaPortada } from "./ideaPortada";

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

describe("idea de la portada", () => {
  it("viaja a Crear una sola vez", () => {
    const s = almacen();
    guardarIdeaPortada("  Empresas rentables y baratas  ", s);
    expect(tomarIdeaPortada(s)).toBe("Empresas rentables y baratas");
    expect(tomarIdeaPortada(s)).toBeNull();
  });

  it("sin almacenamiento no rompe nada", () => {
    expect(() => guardarIdeaPortada("x", null)).not.toThrow();
    expect(tomarIdeaPortada(null)).toBeNull();
  });
});
