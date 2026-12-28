import { describe, expect, it, vi } from "vitest";
import {
  accionesTexto,
  agruparCompras,
  claveErrorImportacion,
  claveMotivoImportacion,
  cuerpoImportacion,
  esFicheroImportable,
  fechaLocalDesdeYmd,
  fechaUtcDesdeYmd,
  celdasMes,
  compraValida,
  costePosicion,
  desplazarMes,
  diferenciaSerie,
  dolares,
  dolaresConSigno,
  fechaCorta,
  fechaLarga,
  fechaEsValida,
  fechaNoFutura,
  filasSeguimiento,
  estadoCoincidencias,
  hoyNY,
  movimientoValido,
  movimientosDe,
  nombreValido,
  nombresDePosiciones,
  nombresDePrecios,
  normalizarNumero,
  numeroCabeEnCompra,
  parsearDecimal,
  parsearPct,
  pctPosicion,
  porcentajeSeguimiento,
  porcentajeSinSigno,
  posicionPendienteBorrado,
  posicionSinCompras,
  posicionSinMovimientos,
  precioActual,
  preciosDesdePosiciones,
  preciosDeLista,
  puntoFinalSerie,
  puntosDeSerie,
  estrategiasElegibles,
  resultadoPosicion,
  sinSerieEstrategia,
  totalesRealizadoDividendos,
  ultimaVenta,
  ventaSinTener,
  ultimoDiaLaborableNY,
  textoNumero,
  tipoMimeFichero,
  tonoPct,
  ymdDesdeFechaLocal,
  ymdDesdeFechaUtc,
  type CompraApi,
  type PosicionApi,
} from "./seguimiento";

type CompraPrueba = CompraApi & { ticker: string };

function compra(parcial: Partial<CompraPrueba>): CompraPrueba {
  return {
    id: "c1",
    ticker: "NVDA",
    tipo: "compra",
    acciones: "10",
    precio: "100",
    fecha: "2026-11-03",
    origen: "manual",
    ...parcial,
  };
}

function posicion(parcial: Partial<PosicionApi>): PosicionApi {
  const compras = [compra({ acciones: "10", precio: "100" }), compra({ id: "c2", acciones: "5", precio: "160" })];
  return {
    ticker: "NVDA",
    acciones: "15",
    precio_medio: "120",
    valor: "2700",
    hoy_pct: "1.5",
    total_pct: "50",
    peso: null,
    cerrada: false,
    compras,
    movimientos: compras,
    ...parcial,
  };
}

describe("filasSeguimiento", () => {
  it("pone las carteras primero y las listas después, sin reordenar dentro de cada clase", () => {
    const filas = filasSeguimiento({
      carteras: [
        { id: "c2", nombre: "Segunda", empresas: 2, valor: "100", dif: "-0.5", estrategia_id: null, contra_estrategia: false, posiciones: [] },
        { id: "c1", nombre: "Primera", empresas: 1, valor: "50", dif: null, estrategia_id: null, contra_estrategia: false, posiciones: [] },
      ],
      listas: [{ id: "l1", nombre: "Vigilar", empresas: 3, items: ["NVDA"], precios: [] }],
    });
    expect(filas.map((f) => [f.tipo, f.id])).toEqual([
      ["cartera", "c2"],
      ["cartera", "c1"],
      ["lista", "l1"],
    ]);
  });

  it("devuelve vacío sin resumen", () => {
    expect(filasSeguimiento(null)).toEqual([]);
    expect(filasSeguimiento(undefined)).toEqual([]);
    expect(filasSeguimiento({ carteras: [], listas: [] })).toEqual([]);
  });
});

describe("agruparCompras", () => {
  it("agrupa por empresa en mayúsculas y pondera el precio medio por acciones", () => {
    const res = agruparCompras([
      compra({ id: "1", ticker: "nvda", acciones: "10", precio: "100" }),
      compra({ id: "2", ticker: "NVDA", acciones: "5", precio: "160" }),
      compra({ id: "3", ticker: "MSFT", acciones: "2", precio: "410.5" }),
    ]);
    expect(res).toHaveLength(2);
    expect(res[0]).toMatchObject({ ticker: "NVDA", acciones: 15, coste: 1800 });
    expect(res[0]?.precioMedio).toBeCloseTo(120);
    expect(res[0]?.compras).toHaveLength(2);
    expect(res[1]).toMatchObject({ ticker: "MSFT", acciones: 2, coste: 821 });
    expect(res[1]?.precioMedio).toBeCloseTo(410.5);
  });

  it("ignora compras con números no válidos", () => {
    expect(agruparCompras([compra({ acciones: "abc" })])).toEqual([]);
  });
});

describe("modos Diario y Total", () => {
  it("elige hoy_pct en Diario y total_pct en Total", () => {
    const pos = posicion({});
    expect(pctPosicion(pos, "diario")).toBe(1.5);
    expect(pctPosicion(pos, "total")).toBe(50);
  });

  it("devuelve nulo sin porcentaje del servidor y tono neutro", () => {
    const pos = posicion({ hoy_pct: null, total_pct: "x" });
    expect(pctPosicion(pos, "diario")).toBeNull();
    expect(pctPosicion(pos, "total")).toBeNull();
    expect(tonoPct(null)).toBe("neutro");
    expect(tonoPct(0)).toBe("bien");
    expect(tonoPct(-0.1)).toBe("mal");
  });
});

describe("formato y derivados de la web", () => {
  it("formatea dólares con separador de miles en es y en", () => {
    expect(dolares(1234.5, "es")).toBe("1.234,50 $");
    expect(dolares(1234.5, "en")).toBe("$1,234.50");
    expect(dolaresConSigno(-12, "es")).toBe("-12,00 $");
    expect(dolaresConSigno(12, "es")).toBe("+12,00 $");
    expect(dolares(Number.NaN, "es")).toBe("-");
    expect(dolaresConSigno(-12, "en")).toBe("-$12.00");
    expect(dolaresConSigno(12, "en")).toBe("+$12.00");
    expect(porcentajeSeguimiento(-2.5, 1, "en")).toBe("−2.5%");
    expect(porcentajeSeguimiento(0, 1, "en")).toBe("0.0%");
    // El peso va sin signo más.
    expect(porcentajeSinSigno(52.5, 1, "en")).toBe("52.5%");
    expect(porcentajeSinSigno(-2.5, 1, "en")).toBe("−2.5%");
  });

  it("formatea acciones sin ceros innecesarios", () => {
    expect(accionesTexto("10.500000", "es")).toBe("10,5");
    expect(accionesTexto("abc", "es")).toBe("abc");
  });

  it("calcula precio actual, coste y resultado desde valor y compras", () => {
    const pos = posicion({});
    expect(precioActual(pos)).toBe(180);
    // El precio directo del detalle manda sobre el derivado (P1).
    expect(precioActual(posicion({ precio: "181.25" }))).toBe(181.25);
    expect(costePosicion(pos)).toBe(1800);
    expect(resultadoPosicion(pos)).toBe(900);
    expect(precioActual(posicion({ valor: null }))).toBeNull();
    expect(parsearPct(undefined)).toBeNull();
    expect(parsearPct("")).toBeNull();
    expect(parsearPct("2.5")).toBe(2.5);
  });
});

describe("serie de Comparar", () => {
  const serie = {
    c: ["0", "1.5", "2"], s: ["0", "0.5", "1"], e: ["0", "2"], excluidas: [],
    d: ["2026-12-18", "2026-12-21", "2026-12-22"], t: [], inicio: "2026-12-18",
  };

  it("une las tres series por índice y deja la estrategia en nulo si falta", () => {
    expect(puntosDeSerie(serie)).toEqual([
      { c: 0, s: 0, e: 0, fecha: "2026-12-18" },
      { c: 1.5, s: 0.5, e: 2, fecha: "2026-12-21" },
      { c: 2, s: 1, e: null, fecha: "2026-12-22" },
    ]);
    expect(puntosDeSerie(null)).toEqual([]);
    expect(puntosDeSerie({ c: ["x"], s: ["1"], e: [], excluidas: [], d: [], t: [], inicio: null })).toEqual([]);
  });

  it("toma el último punto y la diferencia contra la referencia elegida", () => {
    expect(puntoFinalSerie(serie)).toEqual({ c: 2, s: 1, e: null });
    expect(puntoFinalSerie(null)).toEqual({ c: null, s: null, e: null });
    expect(diferenciaSerie(serie, true)).toBe(1);
    expect(diferenciaSerie({ c: ["3"], s: ["1"], e: ["2.5"], excluidas: [], d: [], t: [], inicio: null }, true)).toBeCloseTo(0.5);
    expect(diferenciaSerie({ c: ["3"], s: ["1"], e: ["2.5"], excluidas: [], d: [], t: [], inicio: null }, false)).toBe(2);
  });

  it("extrae precios de lista desde posiciones del servidor", () => {
    expect(preciosDesdePosiciones([posicion({})])).toEqual({ NVDA: { precio: 180, hoy: 1.5 } });
    expect(preciosDesdePosiciones([posicion({ valor: null, hoy_pct: null })])).toEqual({
      NVDA: { precio: null, hoy: null },
    });
  });

  it("acorta fechas de compra sin inventar día distinto", () => {
    expect(fechaCorta("2026-11-03", "es")).toContain("3");
    expect(fechaCorta("no-fecha", "es")).toBe("no-fecha");
  });

  it("fecha larga con día de semana para la lectura de la curva (D2)", () => {
    expect(fechaLarga("2026-12-22", "es")).toContain("22");
    expect(fechaLarga("2026-12-22", "en")).toContain("22");
    // Fuera del año actual lleva el año.
    expect(fechaLarga("2020-01-06", "es")).toContain("2020");
    expect(fechaLarga("no-fecha", "es")).toBe("no-fecha");
  });
});

describe("parseo decimal de las hojas, como en la web", () => {
  it("acepta coma y punto decimales y miles en ambos formatos", () => {
    expect(parsearDecimal("172,40")).toBe(172.4);
    expect(parsearDecimal("172.40")).toBe(172.4);
    expect(parsearDecimal("1.234,56")).toBe(1234.56);
    expect(parsearDecimal("1,234.56")).toBe(1234.56);
    expect(parsearDecimal("1.234.567")).toBe(1234567);
    expect(parsearDecimal("1,234,567")).toBe(1234567);
    // Un solo grupo de tres cifras: miles en el idioma que usa miles ahí (B7).
    expect(parsearDecimal("1.234", "en")).toBe(1.234);
    expect(parsearDecimal("175.125", "en")).toBe(175.125);
    expect(parsearDecimal("1,234", "es")).toBe(1.234);
    expect(parsearDecimal("175,125", "es")).toBe(175.125);
    expect(parsearDecimal("1,250", "en")).toBe(1250);
    expect(parsearDecimal("1.250", "es")).toBe(1250);
    expect(parsearDecimal("1.234")).toBe(1234);
    expect(parsearDecimal("$ 1.234,56")).toBe(1234.56);
    expect(parsearDecimal("-2,5")).toBe(-2.5);
    expect(parsearDecimal("10")).toBe(10);
  });

  it("rechaza lo que la web rechaza", () => {
    expect(parsearDecimal("")).toBeNull();
    expect(parsearDecimal("abc")).toBeNull();
    expect(parsearDecimal("1,2,3")).toBeNull();
    expect(parsearDecimal("12,34,56")).toBeNull();
    expect(parsearDecimal("1.23.4")).toBeNull();
    expect(parsearDecimal("--1")).toBeNull();
  });

  it("normaliza al envío en punto decimal y formatea editable por idioma", () => {
    expect(normalizarNumero("172,40")).toBe("172.4");
    expect(normalizarNumero("1.234,56 €")).toBe("1234.56");
    expect(normalizarNumero("x")).toBeNull();
    expect(textoNumero("172.400000", "es")).toBe("172,4");
    expect(textoNumero("172.400000", "en")).toBe("172.4");
    expect(textoNumero("1000", "es")).toBe("1000");
  });

  it("valida la compra: positivas y fecha real no futura", () => {
    expect(compraValida("10", "172,40", "2026-11-03")).toBe(true);
    expect(compraValida("0", "172,40", "2026-11-03")).toBe(false);
    expect(compraValida("10", "-1", "2026-11-03")).toBe(false);
    expect(compraValida("10", "x", "2026-11-03")).toBe(false);
    expect(fechaEsValida("2026-02-30")).toBe(false);
    expect(fechaEsValida("03/11/2026")).toBe(false);
    expect(fechaNoFutura("2026-11-04", "2026-11-03")).toBe(false);
    expect(fechaNoFutura("2026-11-03", "2026-11-03")).toBe(true);
    // Fin de semana y antes de 1970 no son fecha de compra (B26).
    expect(fechaNoFutura("2026-11-07", "2026-12-22")).toBe(false);
    expect(fechaNoFutura("2026-11-08", "2026-12-22")).toBe(false);
    expect(fechaNoFutura("2026-11-09", "2026-12-22")).toBe(true);
    expect(fechaNoFutura("1969-12-31", "2026-12-22")).toBe(false);
    expect(fechaNoFutura("1970-01-01", "2026-12-22")).toBe(true);
    expect(compraValida("10", "172,40", "2026-11-07")).toBe(false);
    expect(hoyNY(new Date("2026-11-03T23:30:00Z"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("valida el nombre entre 1 y 60 tras recortar", () => {
    expect(nombreValido(" Mi cartera ")).toBe(true);
    expect(nombreValido("")).toBe(false);
    expect(nombreValido("   ")).toBe(false);
    expect(nombreValido("x".repeat(60))).toBe(true);
    expect(nombreValido("x".repeat(61))).toBe(false);
  });
});

describe("importación: fichero y multipart", () => {
  it("acepta solo csv y xlsx, sin importar mayúsculas", () => {
    expect(esFicheroImportable("mis-compras.csv")).toBe(true);
    expect(esFicheroImportable("MIS-COMPRAS.XLSX")).toBe(true);
    expect(esFicheroImportable("mis-compras.xls")).toBe(false);
    expect(esFicheroImportable("mis-compras")).toBe(false);
  });

  it("pone el tipo por extensión aunque Android anuncie otro", () => {
    expect(tipoMimeFichero("a.xlsx", "application/vnd.ms-excel")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(tipoMimeFichero("a.CSV")).toBe("text/csv");
    expect(tipoMimeFichero("a.bin", " application/zip ")).toBe("application/zip");
    expect(tipoMimeFichero("a.bin")).toBe("application/octet-stream");
  });

  it("adjunta el fichero como Blob con su nombre, como convierte el fetch de la app", () => {
    const llamadas: unknown[][] = [];
    class FormDataFalsa {
      append(...args: unknown[]) {
        llamadas.push(args);
      }
    }
    vi.stubGlobal("FormData", FormDataFalsa);
    const contenido = new Blob(["empresa,acciones,precio,fecha"], { type: "text/csv" });
    try {
      cuerpoImportacion({ name: "mis-compras.csv", contenido });
      cuerpoImportacion({ name: "mis-compras.csv", contenido }, "cartera-1");
    } finally {
      vi.unstubAllGlobals();
    }
    expect(llamadas).toEqual([
      ["fichero", contenido, "mis-compras.csv"],
      ["fichero", contenido, "mis-compras.csv"],
      ["cartera_id", "cartera-1"],
    ]);
  });

  it("mapea cada código de error y motivo a su clave, como la web", () => {
    expect(claveErrorImportacion("fichero_grande")).toBe("seguimiento_importar_error_fichero_grande");
    expect(claveErrorImportacion("demasiadas_filas")).toBe("seguimiento_importar_error_demasiadas_filas");
    expect(claveErrorImportacion("cabecera")).toBe("seguimiento_importar_error_cabecera");
    expect(claveErrorImportacion("separador_ambiguo")).toBe("seguimiento_importar_error_separador_ambiguo");
    expect(claveErrorImportacion("separador")).toBe("seguimiento_importar_error_separador");
    expect(claveErrorImportacion("formato")).toBe("seguimiento_importar_error_formato");
    expect(claveErrorImportacion("otro")).toBe("seguimiento_importar_error_formato");
    expect(claveMotivoImportacion("ticker_desconocido")).toBe("seguimiento_motivo_ticker_desconocido");
    expect(claveMotivoImportacion("fecha_futura")).toBe("seguimiento_motivo_fecha_futura");
    expect(claveMotivoImportacion("limite")).toBe("seguimiento_motivo_limite");
    expect(claveMotivoImportacion("otro")).toBe("seguimiento_motivo_desconocido");
    expect(claveMotivoImportacion("venta_supera")).toBe("seguimiento_motivo_venta_supera");
    expect(claveMotivoImportacion("split_omitido")).toBe("seguimiento_motivo_split_omitido");
    expect(claveMotivoImportacion("venta_no_soportada")).toBe("seguimiento_motivo_venta_no_soportada");
    expect(claveMotivoImportacion("dividendo_no_soportado")).toBe("seguimiento_motivo_dividendo_no_soportado");
    expect(claveMotivoImportacion("tipo_no_soportado")).toBe("seguimiento_motivo_tipo_no_soportado");
    expect(claveMotivoImportacion("numero_ambiguo")).toBe("seguimiento_motivo_numero_ambiguo");
    expect(claveErrorImportacion("fichero_vacio")).toBe("seguimiento_importar_error_vacio");
  });
});

describe("selector de fecha: ida y vuelta sin cambio de día", () => {
  it("convierte el texto a fecha local y UTC a mediodía y vuelve igual", () => {
    const local = fechaLocalDesdeYmd("2026-11-03");
    const utc = fechaUtcDesdeYmd("2026-11-03");
    expect(local).not.toBeNull();
    expect(utc).not.toBeNull();
    expect(ymdDesdeFechaLocal(local as Date)).toBe("2026-11-03");
    expect(ymdDesdeFechaUtc(utc as Date)).toBe("2026-11-03");
    expect((utc as Date).toISOString().slice(0, 10)).toBe("2026-11-03");
  });

  it("rechaza textos que no son fecha real y fechas rotas", () => {
    expect(fechaLocalDesdeYmd("03/11/2026")).toBeNull();
    expect(fechaUtcDesdeYmd("2026-02-30")).toBeNull();
    expect(ymdDesdeFechaLocal(new Date("x"))).toBe("");
    expect(ymdDesdeFechaUtc(new Date("x"))).toBe("");
  });
});

describe("numeroCabeEnCompra y compra válida, como en la web (B25)", () => {
  it("acepta cantidades normales y rechaza lo que la BD no admite sin 500", () => {
    expect(numeroCabeEnCompra("10")).toBe(true);
    expect(numeroCabeEnCompra("1,234")).toBe(true);
    expect(numeroCabeEnCompra("1.234")).toBe(true);
    expect(compraValida("1.250", "10", "2026-11-03", "es")).toBe(true);
    expect(numeroCabeEnCompra("0.000001")).toBe(true);
    expect(numeroCabeEnCompra("0.0000001")).toBe(false);
    expect(numeroCabeEnCompra("1000000000000")).toBe(false);
    expect(numeroCabeEnCompra("999999999999")).toBe(true);
    expect(numeroCabeEnCompra("0")).toBe(false);
    expect(numeroCabeEnCompra("-1")).toBe(false);
    expect(numeroCabeEnCompra("x")).toBe(false);
    expect(compraValida("10000000000000", "10", "2026-11-03")).toBe(false);
    expect(compraValida("10", "0,0000001", "2026-11-03")).toBe(false);
  });
});

describe("posicionSinCompras con deshacer pendiente (B6)", () => {
  it("recalcula acciones, coste, valor y total sin la compra oculta", () => {
    const pos = posicion({});
    const res = posicionSinCompras(pos, new Set(["c2"]));
    expect(res.compras.map((c) => c.id)).toEqual(["c1"]);
    expect(Number(res.acciones)).toBe(10);
    expect(Number(res.precio_medio)).toBe(100);
    expect(Number(res.valor)).toBe(1800);
    expect(Number(res.total_pct)).toBeCloseTo(80);
    expect(resultadoPosicion(res)).toBe(800);
    // Sin el peso viejo: depende del total de la cartera.
    expect(res.peso).toBeNull();
  });

  it("con lotes de antes y después de un split, quitar uno no inventa el resto", () => {
    const comprasSplit = [
      { id: "pre", tipo: "compra", acciones: "10", acciones_ajustadas: "100", precio: "480", fecha: "2024-01-02", origen: "manual" },
      { id: "post", tipo: "compra", acciones: "10", acciones_ajustadas: "10", precio: "180", fecha: "2026-12-01", origen: "manual" },
    ];
    const conSplit: PosicionApi = {
      ticker: "NVDA",
      nombre: null,
      acciones: "110",
      precio_medio: "60",
      valor: "19800",
      hoy_pct: "1",
      total_pct: "35",
      peso: null,
      cerrada: false,
      compras: comprasSplit,
      movimientos: comprasSplit,
    };
    const sinPre = posicionSinCompras(conSplit, new Set(["pre"]));
    expect(Number(sinPre.acciones)).toBe(10);
    expect(Number(sinPre.valor)).toBe(1800);
    expect(Number(sinPre.precio_medio)).toBe(180);
    const sinPost = posicionSinCompras(conSplit, new Set(["post"]));
    expect(Number(sinPost.acciones)).toBe(100);
    expect(Number(sinPost.valor)).toBe(18000);
    expect(Number(sinPost.precio_medio)).toBe(48);
  });

  it("sin compras ocultas devuelve las mismas cifras", () => {
    const res = posicionSinCompras(posicion({}), new Set<string>());
    expect(res.compras).toHaveLength(2);
    expect(Number(res.acciones)).toBe(15);
    expect(Number(res.valor)).toBe(2700);
  });
});

describe("nombres y precios que ya manda la API (P1, F1)", () => {
  it("extrae nombres de posiciones y de precios de lista", () => {
    expect(nombresDePosiciones([posicion({ nombre: "Nvidia" }), posicion({ ticker: "KO", nombre: null })])).toEqual({
      NVDA: "Nvidia",
    });
    expect(
      nombresDePrecios([
        { ticker: "NVDA", nombre: "Nvidia", precio: "180", hoy_pct: "1.5" },
        { ticker: "KO", nombre: null, precio: null, hoy_pct: null },
      ]),
    ).toEqual({ NVDA: "Nvidia" });
  });

  it("convierte los precios de la lista con precio y variación de hoy", () => {
    expect(
      preciosDeLista([
        { ticker: "nvda", nombre: "Nvidia", precio: "180.5", hoy_pct: "1.5" },
        { ticker: "KO", nombre: null, precio: null, hoy_pct: null },
      ]),
    ).toEqual({
      NVDA: { precio: 180.5, hoy: 1.5 },
      KO: { precio: null, hoy: null },
    });
    expect(preciosDeLista(undefined)).toEqual({});
    expect(nombresDePosiciones([])).toEqual({});
  });
});

describe("ultimoDiaLaborableNY, el defecto de una compra", () => {
  it("retrocede el fin de semana al viernes y deja el lunes", () => {
    expect(ultimoDiaLaborableNY(new Date("2026-12-19T15:00:00Z"))).toBe("2026-12-18");
    expect(ultimoDiaLaborableNY(new Date("2026-12-20T15:00:00Z"))).toBe("2026-12-18");
    expect(ultimoDiaLaborableNY(new Date("2026-12-21T15:00:00Z"))).toBe("2026-12-21");
  });
});

describe("calendario del selector de fecha Android", () => {
  it("desplaza el mes conservando el día válido", () => {
    expect(desplazarMes("2026-12-22", -1)).toBe("2026-11-22");
    expect(desplazarMes("2026-12-31", 1)).toBe("2027-01-31");
    expect(desplazarMes("2026-01-31", 1)).toBe("2026-02-28");
    expect(desplazarMes("2026-12-22", -1000)).toBe("1970-01-22");
  });

  it("reparte las celdas empezando en lunes, con huecos fuera del mes", () => {
    const diciembre = celdasMes("2026-12-22");
    expect(diciembre).toHaveLength(42);
    expect(diciembre[0]).toBeNull();
    expect(diciembre[1]).toBe("2026-12-01");
    expect(diciembre[31]).toBe("2026-12-31");
    expect(diciembre[32]).toBeNull();
    const febrero = celdasMes("2026-02-10");
    expect(febrero[6]).toBe("2026-02-01");
    expect(celdasMes("no-es-fecha")).toEqual([]);
  });
});

describe("estrategia sin serie y borradores (B3)", () => {
  it("detecta la estrategia enlazada sin serie para comparar con el S&P 500", () => {
    const sinE = { c: ["0", "1"], s: ["0", "0.5"], e: [], excluidas: [], d: [], t: [], inicio: null };
    const conE = { c: ["0", "1"], s: ["0", "0.5"], e: ["0", "0.2"], excluidas: [], d: [], t: [], inicio: null };
    expect(sinSerieEstrategia(sinE, true)).toBe(true);
    expect(sinSerieEstrategia(conE, true)).toBe(false);
    expect(sinSerieEstrategia(sinE, false)).toBe(false);
    expect(sinSerieEstrategia(null, true)).toBe(false);
    expect(sinSerieEstrategia({ c: [], s: [], e: [], excluidas: [], d: [], t: [], inicio: null }, true)).toBe(false);
  });

  it("excluye los borradores del selector de estrategia", () => {
    const lista = [
      { id: "1", estado: "jugando" },
      { id: "2", estado: "borrador" },
      { id: "3", estado: "apuntada" },
    ];
    expect(estrategiasElegibles(lista).map((e) => e.id)).toEqual(["1", "3"]);
  });
});

describe("F2 serie vacia y F3 movimientos del servidor", () => {
  it("la estrategia que aun no empezo viaja vacia y vale nulo, nunca cero", () => {
    const serie = {
      c: ["0", "10", "21"],
      s: ["0", "1", "2"],
      e: ["", "0", "10"],
      excluidas: [],
      d: ["2026-12-10", "2026-12-14", "2026-12-15"],
      t: [],
      inicio: "2026-12-10",
    };
    expect(puntosDeSerie(serie).map((p) => p.e)).toEqual([null, 0, 10]);
    expect(puntoFinalSerie(serie)).toEqual({ c: 21, s: 2, e: 10 });
    // Tramo comun desde que la estrategia tiene valor: la cartera sube un 10 % ahi.
    expect(diferenciaSerie(serie, true)).toBeCloseTo(0);
    expect(diferenciaSerie(serie, false)).toBe(19);
    expect(sinSerieEstrategia({ ...serie, e: ["", "", ""] }, true)).toBe(true);
  });

  it("el coste vivo es el restante del servidor, no la suma de compras crudas", () => {
    const conVenta = posicion({
      acciones: "6",
      precio_medio: "100",
      coste_restante: "600",
      realizado: "-50",
      dividendos: "20",
      compras: [compra({ acciones: "10", precio: "100" })],
      movimientos: [compra({ acciones: "10", precio: "100" })],
    });
    expect(costePosicion(conVenta)).toBe(600);
    expect(costePosicion(posicion({}))).toBe(1800);
    expect(totalesRealizadoDividendos([conVenta, posicion({ realizado: "10.5", dividendos: "5" })])).toEqual({
      realizado: -39.5,
      dividendos: 25,
    });
  });

  it("valida cada tipo de movimiento con sus campos", () => {
    const base = { acciones: "4", precio: "150", importe: "", fecha: "2026-11-03" };
    expect(movimientoValido("compra", base)).toBe(true);
    expect(movimientoValido("venta", base)).toBe(true);
    expect(movimientoValido("venta", { ...base, acciones: "" })).toBe(false);
    expect(movimientoValido("dividendo", { ...base, importe: "25,50" })).toBe(true);
    expect(movimientoValido("dividendo", { ...base, importe: "" })).toBe(false);
    expect(movimientoValido("dividendo", { ...base, importe: "25", fecha: "2026-11-07" })).toBe(false);
  });

  it("localiza la ultima venta y recalcula sin ella solo al deshacer", () => {
    const movs = [
      compra({ id: "b1", tipo: "compra", acciones: "10", precio: "100" }),
      compra({ id: "d1", tipo: "dividendo", acciones: null, precio: null, importe: "20", fecha: "2026-11-10" }),
      compra({ id: "v1", tipo: "venta", acciones: "4", precio: "150", fecha: "2026-11-17", realizado: "200" }),
    ];
    const pos = posicion({
      acciones: "6",
      precio_medio: "100",
      coste_restante: "600",
      realizado: "200",
      dividendos: "20",
      precio: "180",
      valor: "1080",
      compras: [movs[0]!],
      movimientos: movs,
    });
    expect(ultimaVenta(pos)?.id).toBe("v1");
    const sinVenta = posicionSinMovimientos(pos, new Set(["v1"]));
    expect(sinVenta.movimientos.map((m) => m.id)).toEqual(["b1", "d1"]);
    expect(Number(sinVenta.acciones)).toBe(10);
    expect(sinVenta.coste_restante).toBe("1000");
    expect(sinVenta.realizado).toBe("0");
    expect(sinVenta.dividendos).toBe("20");
    expect(Number(sinVenta.total_pct)).toBeCloseTo(80);
    const cerrada = posicionSinMovimientos(pos, new Set(["b1", "v1"]));
    expect(cerrada.cerrada).toBe(true);
    expect(cerrada.dividendos).toBe("20");
  });

  it("usa el factor del lote previo a la venta, no uno global mezclado con el split", () => {
    const movs = [
      compra({ id: "pre", tipo: "compra", acciones: "10", acciones_ajustadas: "100", precio: "480", fecha: "2024-01-02" }),
      compra({ id: "post", tipo: "compra", acciones: "10", acciones_ajustadas: "10", precio: "180", fecha: "2026-11-03" }),
      compra({ id: "ven", tipo: "venta", acciones: "5", precio: "200", fecha: "2026-12-01" }),
    ];
    const pos = posicion({
      acciones: "105",
      precio: "190",
      valor: "19950",
      compras: [movs[0]!, movs[1]!],
      movimientos: movs,
    });
    const replay = posicionSinMovimientos(pos, new Set());
    expect(replay.acciones).toBe("105");
    expect(replay.coste_restante).toBe("6300");
    expect(replay.realizado).toBe("700");
  });
});

describe("revision: servidor anterior, coincidencias, venta sin tener y borrado pendiente", () => {
  it("una posicion sin movimientos vuelve a las compras sin lanzar", () => {
    const vieja = {
      ticker: "NVDA",
      acciones: "15",
      precio_medio: "120",
      valor: "2700",
      hoy_pct: "1.5",
      total_pct: "50",
      compras: [
        compra({ id: "v1", acciones: "10", precio: "100" }),
        compra({ id: "v2", acciones: "5", precio: "160" }),
      ],
    } as unknown as PosicionApi;
    expect(movimientosDe(vieja).map((m) => m.id)).toEqual(["v1", "v2"]);
    expect(movimientosDe({ ...vieja, movimientos: undefined }).map((m) => m.id)).toEqual(["v1", "v2"]);
    expect(movimientosDe({ ...vieja, movimientos: null }).map((m) => m.id)).toEqual(["v1", "v2"]);
    expect(movimientosDe({ ...vieja, movimientos: [] }).map((m) => m.id)).toEqual(["v1", "v2"]);
    const replay = posicionSinMovimientos(vieja, new Set(["v2"]));
    expect(replay.movimientos.map((m) => m.id)).toEqual(["v1"]);
    expect(Number(replay.acciones)).toBe(10);
    expect(ultimaVenta(vieja)).toBeUndefined();
    expect(totalesRealizadoDividendos([vieja])).toEqual({ realizado: 0, dividendos: 0 });
    expect(costePosicion(vieja)).toBe(1800);
  });

  it("la fila de coincidencias distingue sin estrategia, cargando, error y lista", () => {
    expect(estadoCoincidencias(null, false, false)).toBe("sin");
    expect(estadoCoincidencias(undefined, false, true)).toBe("sin");
    expect(estadoCoincidencias("e1", false, false)).toBe("cargando");
    expect(estadoCoincidencias("e1", false, true)).toBe("error");
    expect(estadoCoincidencias("e1", true, false)).toBe("listo");
    expect(estadoCoincidencias("e1", true, true)).toBe("listo");
  });

  it("vender lo que no se tiene o esta cerrado bloquea, comprar no", () => {
    const abierta = posicion({ ticker: "AAPL" });
    const cerradaPos = posicion({ ticker: "KO", cerrada: true, acciones: "0" });
    const base = { tipo: "venta" as const, ticker: "MSFT", disponiblesProp: null, posiciones: [abierta, cerradaPos] };
    expect(ventaSinTener({ ...base, posicionElegida: null })).toBe(true);
    expect(ventaSinTener({ ...base, ticker: "KO", posicionElegida: cerradaPos })).toBe(true);
    expect(ventaSinTener({ ...base, ticker: "AAPL", posicionElegida: abierta })).toBe(false);
    expect(ventaSinTener({ ...base, tipo: "compra", posicionElegida: null })).toBe(false);
    expect(ventaSinTener({ ...base, ticker: null, posicionElegida: null })).toBe(false);
    expect(ventaSinTener({ ...base, disponiblesProp: 3, posicionElegida: null })).toBe(false);
    expect(ventaSinTener({ ...base, posiciones: undefined, posicionElegida: null })).toBe(false);
  });

  it("ocultar todos los movimientos es borrado pendiente, ocultar uno no", () => {
    const pos = posicion({});
    expect(posicionPendienteBorrado(pos, new Set(["c1"]))).toBe(false);
    expect(posicionPendienteBorrado(pos, new Set(["c1", "c2"]))).toBe(true);
    expect(posicionPendienteBorrado(pos, new Set())).toBe(false);
    const sinMovs = posicion({ compras: [], movimientos: [] });
    expect(posicionPendienteBorrado(sinMovs, new Set(["c1"]))).toBe(false);
  });
});
