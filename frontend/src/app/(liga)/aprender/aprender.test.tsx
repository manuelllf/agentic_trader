// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { createTranslator } from "use-intl/core";
import learn from "@vennett/textos/messages/es/learn.json";
import help from "@vennett/textos/messages/es/help.json";
import legal from "@vennett/textos/messages/es/legal.json";
import strategies from "@vennett/textos/messages/es/strategies.json";
import type { CicloAprender, MercadoAprender } from "@/lib/aprender";
import { guiasVisibles, todasLasGuias } from "./guias";
import { DeslizadorRoe } from "./_ui/DeslizadorRoe";
import { Hora } from "./_ui/Hora";
import { RelojCierre } from "./_ui/RelojCierre";
import { PrimerosPasos } from "./_ui/PrimerosPasos";
import { CuerpoGuia } from "./_ui/Guias";
import Aprender from "./page";
import PaginaGuia from "./[guia]/page";

const sesion = vi.hoisted(() => ({ estado: "fuera" }));
const getPrimerosPasos = vi.hoisted(() => vi.fn());
const datos = vi.hoisted(() => ({ ciclo: null as unknown, mercado: null as unknown, activos: true }));
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => sesion }));
vi.mock("@/lib/liga/api", () => ({ getPrimerosPasos }));
vi.mock("@/lib/liga/activos", () => ({ activosDisponibles: async () => datos.activos }));
vi.mock("@/lib/aprender", async orig => ({
  ...(await orig<typeof import("@/lib/aprender")>()),
  leerCiclo: async () => datos.ciclo,
  leerMercado: async () => datos.mercado,
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator: crear } = await import("use-intl/core");
  const es = await import("@vennett/textos/messages/es/learn.json");
  const ayuda = await import("@vennett/textos/messages/es/help.json");
  const legales = await import("@vennett/textos/messages/es/legal.json");
  const estr = await import("@vennett/textos/messages/es/strategies.json");
  const comun = await import("@vennett/textos/messages/es/common.json");
  const m = { ...es.default, ...ayuda.default, ...legales.default, ...estr.default, firma_articulo: comun.default.firma_articulo };
  return { getTranslations: async () => crear({ locale: "es", messages: m }), getLocale: async () => "es" };
});
vi.mock("../_ui/BarraPestanas", () => ({ BarraPestanas: () => <nav data-testid="pestanas" /> }));
vi.mock("../legal/datos", () => ({ Contacto: () => <a href="mailto:hola@x.test">correo</a> }));

const messages = { ...learn, ...help, ...legal, ...strategies, firma_articulo: "Por {autor}" };
const tes = createTranslator({ locale: "es", messages });
const mercado: MercadoAprender = { foto_id: 1, total: 5738, roe: { minimo: 0, maximo: 2, paso: 1, defecto: 1, pasan: [900, 537, 196] } };
const ciclo: CicloAprender = {
  jornada: { numero: 2, dia_base: "2026-10-30", dia_inicio: "2026-11-02", dia_fin: "2026-11-30" },
  escaneo: "2026-10-30T20:45:00Z", cierre_jornada: "2026-10-30T21:30:00Z", corte: "2026-10-30T22:00:00Z",
  cierre_cambios: "2026-11-02T14:00:00Z", apertura: "2026-11-02T14:30:00Z",
  premio: { visible: false },
};
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
  sesion.estado = "fuera";
  datos.ciclo = ciclo;
  datos.mercado = mercado;
  datos.activos = true;
  getPrimerosPasos.mockReset();
  getPrimerosPasos.mockResolvedValue({ estrategia: false, apuntada: false, jornada_cerrada: false });
});
afterEach(() => act(() => root.unmount()));
async function render(children: ReactNode) {
  await act(async () => { root.render(<NextIntlClientProvider locale="es" messages={messages}>{children}</NextIntlClientProvider>); });
}
async function pintarIndice(c: unknown) {
  datos.ciclo = c;
  await render(await Aprender());
}
async function pintarGuia(slug: string, c: unknown = ciclo) {
  datos.ciclo = c;
  await render(await PaginaGuia({ params: Promise.resolve({ guia: slug }) }));
}

it("no hay guía del premio", () => {
  expect(guiasVisibles()).toHaveLength(4);
  expect(guiasVisibles().map(g => g.slug)).not.toContain("el-premio");
});
it("actualiza el recuento y el relleno al mover el umbral", async () => {
  await render(<DeslizadorRoe mercado={mercado} />);
  expect(container.querySelector(".recuento b")?.textContent).toBe("537");
  const input = container.querySelector("input")!;
  expect(input.style.getPropertyValue("--p")).toBe("50%");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "2");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(container.querySelector(".recuento b")?.textContent).toBe("196");
  expect(input.style.getPropertyValue("--p")).toBe("100%");
});
it("muestra la hora de Madrid y Nueva York", async () => {
  await render(<><Hora iso="2026-11-02T14:00:00Z" formato="hora" zona="Europe/Madrid" /><Hora iso="2026-11-02T14:00:00Z" formato="hora" zona="America/New_York" /></>);
  expect(Array.from(container.querySelectorAll("time"), e => e.textContent)).toEqual(["15:00", "09:00"]);
});
it("un plazo a medianoche en la zona pedida se enseña como las 23:59 del día anterior en esa zona", async () => {
  // 05:00 UTC es medianoche de Nueva York; en Madrid son las 06:00, así que solo la zona pedida puede moverlo.
  await render(<><Hora iso="2027-01-01T05:00:00Z" formato="dia" zona="America/New_York" plazo /><Hora iso="2027-01-01T05:00:00Z" formato="hora" zona="America/New_York" plazo /></>);
  expect(Array.from(container.querySelectorAll("time"), e => e.textContent)).toEqual(expect.arrayContaining(["23:59"]));
  expect(container.querySelector("time")?.textContent).toContain("jueves");
});
it("agrupa los hitos por día local, con la hora de Nueva York y la ventana tras el corte", async () => {
  await render(<RelojCierre ciclo={ciclo} zona="Europe/Madrid" />);
  expect(container.querySelectorAll(".cu-cab")).toHaveLength(2);
  expect(container.querySelectorAll("ul.reloj")).toHaveLength(2);
  expect(container.querySelectorAll(".hito")).toHaveLength(5);
  expect(container.querySelectorAll(".hito.clave")).toHaveLength(2);
  expect(container.querySelectorAll(".ventana")).toHaveLength(1);
  expect(container.textContent).toContain("23:00");
  expect(container.textContent).toContain("18:00 NY");
  expect(container.textContent).toContain("Se cierra la jornada de la semana");
});
it("el corte a medianoche de Madrid se agrupa y se enseña el viernes a las 23:59", async () => {
  const invierno: CicloAprender = {
    ...ciclo,
    escaneo: "2027-01-01T21:45:00Z", cierre_jornada: "2027-01-01T22:30:00Z", corte: "2027-01-01T23:00:00Z",
    cierre_cambios: "2027-01-04T14:00:00Z", apertura: "2027-01-04T14:30:00Z",
  };
  await render(<RelojCierre ciclo={invierno} zona="Europe/Madrid" />);
  const horas = Array.from(container.querySelectorAll(".hito .h time"), e => e.textContent);
  expect(horas).toContain("23:59");
  expect(horas).not.toContain("00:00");
  expect(container.querySelectorAll(".cu-cab")).toHaveLength(2);
  expect(container.querySelectorAll(".cu-cab")[0].textContent).toContain("viernes");
});
it("sin sesión no muestra primeros pasos ni los pide", async () => {
  await render(<PrimerosPasos ciclo={ciclo} />);
  expect(container.childElementCount).toBe(0);
  expect(getPrimerosPasos).not.toHaveBeenCalled();
});
it("con sesión muestra los cuatro pasos y el botón para crear", async () => {
  sesion.estado = "dentro";
  await render(<PrimerosPasos ciclo={ciclo} />);
  expect(container.querySelectorAll("li")).toHaveLength(4);
  expect(container.querySelectorAll(".pg-check.si")).toHaveLength(1);
  expect(container.querySelector('a.pg-mini[href="/crear"]')).not.toBeNull();
  expect(getPrimerosPasos).toHaveBeenCalledTimes(1);
});
it("los pasos hechos llevan marca y sin estrategia pendiente no hay botón", async () => {
  sesion.estado = "dentro";
  getPrimerosPasos.mockResolvedValue({ estrategia: true, apuntada: true, jornada_cerrada: false });
  await render(<PrimerosPasos ciclo={ciclo} />);
  expect(container.querySelectorAll(".pg-check.si svg")).toHaveLength(3);
  expect(container.querySelector(".pg-mini")).toBeNull();
});
it("oculta los pasos cuando están todos completos", async () => {
  sesion.estado = "dentro";
  getPrimerosPasos.mockResolvedValue({ estrategia: true, apuntada: true, jornada_cerrada: true });
  await render(<PrimerosPasos ciclo={ciclo} />);
  expect(container.childElementCount).toBe(0);
});

it("el índice sin sesión lista las guías y el próximo cierre, sin pasos", async () => {
  await pintarIndice(ciclo);
  expect(container.querySelector("h1")?.textContent).toBe("Tu primer mes en Vennett");
  expect(container.querySelector('.pg-lead a[href="/como-funciona"]')).not.toBeNull();
  expect(container.querySelectorAll("ul.numerado > li a.cu-celda.con-n")).toHaveLength(4);
  expect(container.querySelector("ul.reqs")).toBeNull();
  expect(container.querySelector(".valor.fuerte time")?.textContent).toMatch(/^\d{2}:00$/);
  expect(container.querySelector(".pg-pie")).not.toBeNull();
});
it("el índice con sesión añade los primeros pasos", async () => {
  sesion.estado = "dentro";
  await pintarIndice(ciclo);
  expect(container.querySelectorAll("ul.reqs > li")).toHaveLength(4);
});
it("el índice no incluye la guía del premio aunque el premio se vea", async () => {
  await pintarIndice({ ...ciclo, premio: { visible: true } });
  expect(container.querySelectorAll("ul.numerado > li")).toHaveLength(4);
  expect(container.querySelector('a[href="/aprender/el-premio"]')).toBeNull();
});

it("la guía lleva barra, índice lateral, firma, siguiente y ayuda", async () => {
  await pintarGuia("que-es-vennett");
  expect(container.querySelector(".pg.con-indice > nav.pg-indice")).not.toBeNull();
  expect(container.querySelectorAll("nav.pg-indice a")).toHaveLength(4);
  expect(container.querySelector("nav.pg-indice a[aria-current]")?.getAttribute("href")).toBe("/aprender/que-es-vennett");
  expect(container.querySelector(".pg-de")?.textContent).toBe("2 min");
  expect(container.querySelector('script[type="application/ld+json"]')).not.toBeNull();
  expect(container.querySelector(".pg-firma")?.textContent).toContain("Lo escribe Manuel Llao");
  expect([...container.querySelectorAll(".pg-firma a")].map(a => [a.textContent, a.getAttribute("href")]))
    .toEqual([["Manuel Llao", "https://www.linkedin.com/in/manuel-llao-freire-a10b69278"], ["quiénes somos", "/quienes-somos"], ["política editorial", "/politica-editorial"]]);
  expect(container.querySelector('a.cu-celda.alta[href="/aprender/crear-tu-estrategia"]')).not.toBeNull();
  expect(container.querySelector(".cu-pie a")).not.toBeNull();
  expect(container.querySelectorAll(".casas svg[role=img]")).toHaveLength(3);
});
it("la última guía visible termina en crear", async () => {
  await pintarGuia("leer-la-clasificacion");
  expect(container.querySelector('a.cu-celda.alta[href="/crear"]')).not.toBeNull();
});
it("la guía 2 pinta los pasos y el deslizador", async () => {
  await pintarGuia("crear-tu-estrategia");
  expect(container.querySelectorAll(".pg-paso")).toHaveLength(5);
  expect(container.querySelector(".pg-regla input")).not.toBeNull();
});
it("la guía 3 pinta el reloj", async () => {
  await pintarGuia("que-pasa-al-cierre");
  expect(container.querySelectorAll("ul.reloj").length).toBeGreaterThan(0);
});
it("la guía 4 pinta la rentabilidad, las jornadas y el enlace a la liga sin bloque de puntos", async () => {
  await pintarGuia("leer-la-clasificacion");
  expect(container.querySelector(".pg-puntos")).toBeNull();
  expect(container.querySelector('a.cu-celda[href="/liga"]')?.textContent).toBe("Ver la clasificación");
});
it("la guía del premio da 404", async () => {
  datos.ciclo = { ...ciclo, premio: { visible: true } };
  await expect(PaginaGuia({ params: Promise.resolve({ guia: "el-premio" }) })).rejects.toThrow();
});
it("las guías generales no entran en la secuencia del primer mes", () => {
  expect(guiasVisibles().map(g => g.slug)).not.toContain("que-es-el-paper-trading");
  expect(todasLasGuias().map(g => g.slug)).toContain("comparar-cartera-con-el-sp-500");
});
it("el índice enlaza las guías generales fuera de la lista numerada", async () => {
  await pintarIndice(ciclo);
  expect(container.querySelectorAll("ul.numerado > li")).toHaveLength(4);
  expect(container.querySelector('a.cu-celda.alta[href="/aprender/que-es-el-paper-trading"]')?.textContent).toContain("Paper trading: practicar en bolsa sin dinero real");
  expect(container.querySelector('a.cu-celda.alta[href="/aprender/comparar-cartera-con-el-sp-500"]')).not.toBeNull();
});
it("una guía general no tiene índice lateral ni siguiente, y vuelve a la lista", async () => {
  await pintarGuia("comparar-cartera-con-el-sp-500");
  expect(container.querySelector("nav.pg-indice")).toBeNull();
  expect(container.querySelectorAll(".pg-sec")).toHaveLength(5);
  expect(container.querySelector('a.cu-celda.alta[href="/screener/mejores-sp500"]')).not.toBeNull();
  expect(container.querySelector('a.cu-celda.alta[href="/aprender"]')?.textContent).toBe("Todas las guías");
  expect(container.querySelector('a[href="/crear"]')).toBeNull();
  const relacionadas = [...container.querySelectorAll(".cu-cab + ul.cu-grupo a.cu-celda")].map(a => a.getAttribute("href"));
  expect(relacionadas).toEqual([
    "/aprender/que-es-el-paper-trading", "/aprender/leer-un-10-q", "/aprender/que-es-el-interes-compuesto",
    "/aprender/que-son-las-comisiones-de-un-fondo", "/aprender/rentabilidad-anualizada-que-es", "/aprender/que-es-la-regla-del-4",
    "/aprender/que-es-la-capitalizacion-bursatil", "/aprender/etf-o-fondo-de-inversion", "/aprender/que-es-la-diversificacion",
    "/aprender/que-es-el-per", "/aprender/per-trailing-y-forward", "/aprender/dividendos-o-recompras-de-acciones",
    "/aprender/que-es-el-drawdown", "/aprender/que-es-un-stop-loss", "/aprender/que-es-mcp",
  ]);
});
it("la guía de MCP enlaza a /mcp solo con el MCP personal activo", async () => {
  try {
    vi.stubEnv("NEXT_PUBLIC_MCP_PERSONAL_ENABLED", "false");
    await pintarGuia("que-es-mcp");
    expect(container.querySelectorAll(".pg-sec")).toHaveLength(5);
    expect(container.querySelector('a.cu-celda.alta[href="/mcp"]')).toBeNull();

    vi.stubEnv("NEXT_PUBLIC_MCP_PERSONAL_ENABLED", "true");
    await pintarGuia("que-es-mcp");
    expect(container.querySelector('a.cu-celda.alta[href="/mcp"]')?.textContent).toContain("Ver cómo conectar tu asistente");
  } finally {
    vi.unstubAllEnvs();
  }
});
it("las guías de consulta con calculadora enlazan a la suya y tienen cinco secciones", async () => {
  const pares = [
    ["que-es-el-interes-compuesto", "/calculadoras/interes-compuesto"],
    ["que-son-las-comisiones-de-un-fondo", "/calculadoras/comisiones-fondos"],
    ["rentabilidad-anualizada-que-es", "/calculadoras/rentabilidad-anualizada"],
    ["que-es-la-regla-del-4", "/calculadoras/fire"],
    ["etf-o-fondo-de-inversion", "/calculadoras/comisiones-fondos"],
  ];
  for (const [guia, calc] of pares) {
    await pintarGuia(guia);
    expect(container.querySelectorAll(".pg-sec")).toHaveLength(5);
    expect(container.querySelector(`a.cu-celda.alta[href="${calc}"]`)).not.toBeNull();
  }
});
it("las guías del PER se enlazan entre sí", async () => {
  await pintarGuia("que-es-el-per");
  expect(container.querySelector('a.cu-celda.alta[href="/aprender/per-trailing-y-forward"]')).not.toBeNull();
  await pintarGuia("per-trailing-y-forward");
  expect(container.querySelector('a.cu-celda.alta[href="/aprender/que-es-el-per"]')).not.toBeNull();
});
it("cada guía pinta su cuerpo", () => {
  for (const clave of ["g1", "g2", "g3", "g4", "g6", "g7", "g8", "g9", "g10", "g11", "g12", "g13", "g14", "g15", "g16", "g17", "g18", "g19", "g20", "g21"] as const) {
    const div = document.createElement("div");
    const r = createRoot(div);
    act(() => { r.render(<NextIntlClientProvider locale="es" messages={messages}><CuerpoGuia clave={clave} ciclo={ciclo} mercado={mercado} t={tes as never} locale="es" /></NextIntlClientProvider>); });
    expect(div.querySelector(".pg-sec, .pg-paso")).not.toBeNull();
    act(() => r.unmount());
  }
});
it("la guía del 10-Q lista sus fuentes en enlaces externos que se abren aparte", () => {
  const div = document.createElement("div");
  const r = createRoot(div);
  act(() => { r.render(<NextIntlClientProvider locale="es" messages={messages}><CuerpoGuia clave="g6" ciclo={ciclo} mercado={mercado} t={tes as never} locale="es" /></NextIntlClientProvider>); });
  const fuentes = [...div.querySelectorAll("ul.cu-grupo a.cu-celda")];
  expect(fuentes).toHaveLength(5);
  expect(fuentes.every(a => a.getAttribute("target") === "_blank" && a.getAttribute("rel")?.includes("noopener"))).toBe(true);
  expect(fuentes[0].getAttribute("href")).toBe("https://www.sec.gov/divisions/corpfin/forms/10q.htm");
  expect(div.querySelector('a[href="/blog/nvda-10q-retraso"]')?.textContent).toBe("nuestro artículo");
  act(() => r.unmount());
});

it("el índice de Aprender enlaza de forma discreta al índice de calculadoras y lleva BreadcrumbList y un único h1", async () => {
  await pintarIndice(ciclo);
  expect(container.querySelectorAll("h1")).toHaveLength(1);
  const enlaceCalc = container.querySelector('a.cu-celda.alta[href="/calculadoras"]');
  expect(enlaceCalc?.textContent).toContain("6 calculadoras gratis");
  const script = container.querySelector('script[type="application/ld+json"]');
  expect(script).not.toBeNull();
  const json = JSON.parse(script!.textContent ?? "{}");
  expect(json["@type"]).toBe("BreadcrumbList");
  expect(json.itemListElement).toEqual([
    { "@type": "ListItem", position: 1, name: "Vennett", item: "https://vennett.app/" },
    { "@type": "ListItem", position: 2, name: "Aprender", item: "https://vennett.app/aprender" },
  ]);
});

it("la guía de comparar cartera con el S&P 500 enlaza a la calculadora de activos y lleva BreadcrumbList y un único h1", async () => {
  await pintarGuia("comparar-cartera-con-el-sp-500");
  expect(container.querySelectorAll("h1")).toHaveLength(1);
  const enlaceActivos = container.querySelector('a.cu-celda.alta[href="/calculadoras/activos"]');
  expect(enlaceActivos?.textContent).toContain("Probar con datos reales");
  const script = container.querySelector('script[type="application/ld+json"]');
  const json = JSON.parse(script!.textContent ?? "[]") as Array<{ "@type": string; itemListElement?: unknown[] }>;
  const migas = json.find(item => item["@type"] === "BreadcrumbList");
  expect(migas?.itemListElement).toEqual([
    { "@type": "ListItem", position: 1, name: "Vennett", item: "https://vennett.app/" },
    { "@type": "ListItem", position: 2, name: "Aprender", item: "https://vennett.app/aprender" },
    { "@type": "ListItem", position: 3, name: "Cómo comparar tu cartera con el S&P 500", item: "https://vennett.app/aprender/comparar-cartera-con-el-sp-500" },
  ]);
});

it("la guía de comparar cartera con el S&P 500 oculta el enlace a activos cuando no hay datos", async () => {
  datos.activos = false;
  await pintarGuia("comparar-cartera-con-el-sp-500");
  expect(container.querySelector('a[href="/calculadoras/activos"]')).toBeNull();
});

it("todas las guías publicadas tienen un único h1 y BreadcrumbList", async () => {
  for (const guia of todasLasGuias()) {
    await pintarGuia(guia.slug);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const script = container.querySelector('script[type="application/ld+json"]');
    const json = JSON.parse(script!.textContent ?? "[]") as Array<{ "@type": string }>;
    expect(json.some(item => item["@type"] === "BreadcrumbList")).toBe(true);
  }
});
