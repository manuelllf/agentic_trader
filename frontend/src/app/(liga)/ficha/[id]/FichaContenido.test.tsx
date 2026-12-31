import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { Ficha } from "@/lib/liga/api";
import { FichaContenido } from "./FichaContenido";

const estado = vi.hoisted(() => ({ ficha: null as Ficha | string | null, cargando: false }));
const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));
vi.mock("next-intl", async (importOriginal) => {
  const strategiesEs = (await import("@vennett/textos/messages/es/strategies.json")).default as Record<string, string>;
  const strategiesEn = (await import("@vennett/textos/messages/en/strategies.json")).default as Record<string, string>;
  return {
    ...(await importOriginal<object>()),
    useLocale: () => idioma.valor,
    useTranslations: () => (clave: string) => (idioma.valor === "en" ? strategiesEn : strategiesEs)[clave] ?? clave,
  };
});
vi.mock("../../_sesion/SesionContext", () => ({ useSesionRequerida: () => ({ estado: "dentro" }) }));
vi.mock("@/lib/liga/cache", () => ({
  invalidar: vi.fn(),
  useCache: (clave: string | null) => ({
    datos: clave?.startsWith("ficha:") ? estado.ficha : undefined,
    cargando: clave?.startsWith("ficha:") ? estado.cargando : false,
    refrescar: vi.fn(),
  }),
  useCacheLectura: () => undefined,
}));
vi.mock("../../_ui", () => ({
  BarraPestanas: () => null,
  escudoCasa: () => ({ color1: "#0B6E68" }),
}));
vi.mock("../../_ui/Hoja", () => ({ Hoja: () => null }));
vi.mock("../../_ui/useMedia", () => ({ useMedia: () => false }));
vi.mock("./CabeceraFicha", () => ({
  CabeceraFicha: (p: { nombre: string; esDueno: boolean; puedeCopiar: boolean; sinAcciones?: boolean }) =>
    <header data-nombre={p.nombre} data-dueno={String(p.esDueno)} data-copiar={String(p.puedeCopiar)} data-sin={String(!!p.sinAcciones)} />,
}));
vi.mock("./CabezaFicha", () => ({ CabezaFicha: () => <div data-pieza="cabeza" /> }));
vi.mock("./CarteraFicha", () => ({ CarteraFicha: () => <div data-pieza="cartera" /> }));
vi.mock("./MetodologiaFicha", () => ({ MetodologiaFicha: () => <div data-pieza="metodo" /> }));
vi.mock("./ResultadosFicha", () => ({
  ResultadosFicha: () => <div data-pieza="resultados" />,
  BloqueSerieFicha: () => <div data-pieza="serie" />,
  BloqueJornadasFicha: () => <div data-pieza="jornadas" />,
}));

const base: Ficha = {
  id: "estrategia-1", nombre: "Foso ancho", casa: null, autor: "Ana", estado: "jugando",
  visibilidad: "publicada", es_dueno: true, escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: null },
  jornadas: [], posiciones: [], receta: {
    id: 1, catalogo_version: 1, creada: "2026-01-01", idea: "", reglas: [], pesos: {}, pregunta: "",
    n_empresas: 5, reparto: "igual", max_por_sector: 2, excluidas: [],
  },
};

beforeEach(() => { estado.ficha = { ...base }; estado.cargando = false; idioma.valor = "es"; });

const conSerie = (): Ficha => ({
  ...base,
  rendimiento: {
    estado: "disponible",
    metodologia: "",
    oficial_hasta: null,
    provisional_hasta: null,
    serie: [
      { dia: "2026-12-15", estrategia: 0, sp500: 0, provisional: false, salto: false },
      { dia: "2026-12-16", estrategia: 1, sp500: 0.5, provisional: false, salto: false },
      { dia: "2026-12-17", estrategia: 3, sp500: 1, provisional: false, salto: false },
    ],
    metricas: null,
  },
});

it("con la curva privada no dice que faltan sesiones; con pocas sesiones sí", () => {
  const falta = "Aún no hay sesiones suficientes para dibujar la curva.";
  const con = (tipo: "privado" | "sin_datos"): Ficha =>
    ({ ...base, rendimiento: { ...conSerie().rendimiento!, estado: tipo, serie: [] } });
  estado.ficha = con("privado");
  expect(renderToStaticMarkup(<FichaContenido id="estrategia-1" />)).not.toContain(falta);
  estado.ficha = { ...con("privado"), jornadas: [
    { numero: 1, jornada_total: 10, rentabilidad: 2, sp500: 1, dia_base: "2026-12-04", dia_fin: "2026-12-11" },
  ] };
  const porJornadas = renderToStaticMarkup(<FichaContenido id="estrategia-1" />);
  expect(porJornadas).toContain("fi-graf-bloque");
  expect(porJornadas).not.toContain("fi-periodos");
  estado.ficha = con("sin_datos");
  expect(renderToStaticMarkup(<FichaContenido id="estrategia-1" />)).toContain(falta);
});

it("en español e inglés pinta los seis periodos iguales y su aria completo", () => {
  estado.ficha = conSerie();
  const salidaEs = renderToStaticMarkup(<FichaContenido id="estrategia-1" />);
  const botonesEs = [...salidaEs.matchAll(/<button[^>]*class="fi-periodo-btn[^"]*"[^>]*>([^<]*)<\/button>/g)];
  expect(botonesEs.map((m) => m[1])).toEqual(["1D", "1S", "1M", "1A", "5A", "TODO"]);
  expect(salidaEs).toContain('aria-label="5A, últimos cinco años"');
  expect(salidaEs).toContain('aria-pressed="true"');

  idioma.valor = "en";
  const salidaEn = renderToStaticMarkup(<FichaContenido id="estrategia-1" />);
  const botonesEn = [...salidaEn.matchAll(/<button[^>]*class="fi-periodo-btn[^"]*"[^>]*>([^<]*)<\/button>/g)];
  expect(botonesEn.map((m) => m[1])).toEqual(["1D", "1W", "1M", "1Y", "5Y", "ALL"]);
  expect(salidaEn).toContain('aria-label="5Y, last five years"');
});

it("pinta la barra, la cabeza, el segmentado de tres vistas y la cartera, en ese orden", () => {
  const salida = renderToStaticMarkup(<FichaContenido id="estrategia-1" />);
  expect(salida).toContain('class="scroll lv-pagina fi"');
  expect(salida).toContain('data-nombre="Foso ancho" data-dueno="true" data-copiar="false"');
  for (const pestana of ["app_ficha_cartera", "app_ficha_metodologia", "app_ficha_resultados"]) expect(salida).toContain(pestana);
  const orden = ["<header", 'data-pieza="cabeza"', 'class="lv-seg fi-seg-app"', 'data-pieza="cartera"'].map((s) => salida.indexOf(s));
  expect(orden).toEqual([...orden].sort((a, b) => a - b));
  expect(salida).not.toContain('data-pieza="metodo"');
});

it("deja copiar una ajena publicada que juega, y no una retirada, una casa ni la tuya", () => {
  estado.ficha = { ...base, es_dueno: false };
  expect(renderToStaticMarkup(<FichaContenido id="estrategia-1" />)).toContain('data-copiar="true"');
  estado.ficha = { ...base, es_dueno: false, estado: "retirada" };
  expect(renderToStaticMarkup(<FichaContenido id="estrategia-1" />)).toContain('data-copiar="false"');
  estado.ficha = { ...base, es_dueno: false, casa: "alpha" };
  expect(renderToStaticMarkup(<FichaContenido id="estrategia-1" />)).toContain('data-copiar="false"');
  estado.ficha = { ...base, es_dueno: false, receta: null };
  expect(renderToStaticMarkup(<FichaContenido id="estrategia-1" />)).toContain('data-copiar="false"');
});

it("mientras carga enseña el esqueleto y la barra sin acciones", () => {
  estado.ficha = null; estado.cargando = true;
  const salida = renderToStaticMarkup(<FichaContenido id="estrategia-1" />);
  expect(salida).toContain('data-sin="true"');
  expect(salida).toContain('class="fi-esq"');
  expect(salida).not.toContain('data-pieza="cabeza"');
});

it("si falla, explica qué pasó y deja reintentar, sin piezas de la ficha", () => {
  estado.ficha = "No existe esa estrategia.";
  const salida = renderToStaticMarkup(<FichaContenido id="estrategia-1" />);
  expect(salida).toContain("No se pudo abrir la ficha");
  expect(salida).toContain("No existe esa estrategia.");
  expect(salida).toContain("Reintentar");
  expect(salida).not.toContain('data-pieza="cartera"');
});
