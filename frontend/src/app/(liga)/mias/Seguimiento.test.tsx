// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Estrategia } from "@/lib/liga/api";
import { invalidar, limpiarPrivado } from "@/lib/liga/cache";
import { reiniciarCapasParaTest } from "@/lib/liga/capas";
import type { CarteraDetalle, CarteraResumen, ListaResumen, SeguimientoResumen, SerieCartera } from "./seguimientoApi";

const estado = vi.hoisted(() => ({
  llamar: vi.fn(),
  buscar: vi.fn(),
  resumen: null as unknown,
  detalle: null as unknown,
  serieSemana: null as unknown,
  coincidencias: null as unknown,
}));

function traducir(catalogo: Record<string, string>, clave: string, valores?: Record<string, string | number>) {
  let texto = catalogo[clave] ?? clave;
  texto = texto.replace(/\{(\w+), plural, one \{((?:[^{}]|\{[^{}]*\})*)\} other \{((?:[^{}]|\{[^{}]*\})*)\}\}/g, (_, nombre: string, uno: string, otros: string) => {
    const n = Number(valores?.[nombre] ?? 0);
    return (n === 1 ? uno : otros).replace(/#/g, String(n));
  });
  return texto.replace(/\{(\w+)\}/g, (_, nombre: string) => String(valores?.[nombre] ?? `{${nombre}}`));
}

const idiomaPrueba = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));

vi.mock("next-intl", async (importOriginal) => {
  const [seguimiento, comun, appMias, app, strategies, league,
    seguimientoEn, comunEn, appMiasEn, appEn, strategiesEn, leagueEn] = await Promise.all([
    import("@vennett/textos/messages/es/seguimiento.json"),
    import("@vennett/textos/messages/es/common.json"),
    import("@vennett/textos/messages/es/appMias.json"),
    import("@vennett/textos/messages/es/app.json"),
    import("@vennett/textos/messages/es/strategies.json"),
    import("@vennett/textos/messages/es/league.json"),
    import("@vennett/textos/messages/en/seguimiento.json"),
    import("@vennett/textos/messages/en/common.json"),
    import("@vennett/textos/messages/en/appMias.json"),
    import("@vennett/textos/messages/en/app.json"),
    import("@vennett/textos/messages/en/strategies.json"),
    import("@vennett/textos/messages/en/league.json"),
  ]);
  const catalogoEs = {
    ...(comun.default as Record<string, string>),
    ...(app.default as Record<string, string>),
    ...(appMias.default as Record<string, string>),
    ...(strategies.default as Record<string, string>),
    ...(league.default as Record<string, string>),
    ...(seguimiento.default as Record<string, string>),
  };
  const catalogoEn = {
    ...(comunEn.default as Record<string, string>),
    ...(appEn.default as Record<string, string>),
    ...(appMiasEn.default as Record<string, string>),
    ...(strategiesEn.default as Record<string, string>),
    ...(leagueEn.default as Record<string, string>),
    ...(seguimientoEn.default as Record<string, string>),
  };
  return {
    ...(await importOriginal<object>()),
    useLocale: () => idiomaPrueba.valor,
    useTranslations: () => (clave: string, valores?: Record<string, string | number>) =>
      traducir(idiomaPrueba.valor === "en" ? catalogoEn : catalogoEs, clave, valores),
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/mias",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("../_ui", () => ({
  BarraPestanas: () => null,
  CabeceraApp: ({ titulo, derecha }: { titulo?: string; derecha?: ReactNode }) => (
    <header><h1>{titulo}</h1><div className="cab-der">{derecha}</div></header>
  ),
  Escudo: () => null,
  cierreDeCambios: () => ({ dia: "", hora: "" }),
}));
vi.mock("../_ui/useMedia", () => ({
  useMedia: () => false,
  useMediaResuelta: () => false,
}));
vi.mock("../_sesion/SesionContext", () => ({
  useSesionRequerida: () => ({ estado: "dentro", yo: { alias: "prueba" } }),
}));
vi.mock("@/components/Confirmar", () => ({
  useConfirmar: () => ({ confirmar: vi.fn(async () => true), dialogo: null }),
}));
vi.mock("@/lib/liga/supabase", () => ({
  tokenSesion: vi.fn(async () => ({ token: "t", uid: "u", aal: "aal1" })),
  sesionCaducada: vi.fn(),
}));
vi.mock("@/lib/liga/ficha", () => ({ precargarFicha: vi.fn() }));
vi.mock("@/lib/liga/api", () => ({
  llamar: (...args: unknown[]) => estado.llamar(...args),
  buscarUniverso: (...args: unknown[]) => estado.buscar(...args),
  misEstrategias: vi.fn(async () => []),
  leerBorrador: vi.fn(async () => null),
  getCatalogoAmpliado: vi.fn(async () => ({})),
  getPortada: vi.fn(async () => ({ temporada: null, proxima: null, en_juego: null, ultima_cerrada: null })),
  getClasificacion: vi.fn(async () => ({})),
  getJornadaPublica: vi.fn(async () => ({})),
  miVentana: vi.fn(async () => []),
  getFicha: vi.fn(async () => null),
  previsualizarSeleccion: vi.fn(async () => null),
  apuntar: vi.fn(async () => null),
  desapuntar: vi.fn(async () => null),
  cadaDia1: vi.fn(async () => null),
  borrarEstrategia: vi.fn(async () => true),
  borrarBorrador: vi.fn(async () => true),
}));

import { VistaSeguimiento, type VistaSeguimientoProps } from "./Seguimiento";
import { HojaMovimiento } from "./HojasSeguimiento";
import Mias from "./page";

const ESTRATEGIA: Estrategia = {
  id: "e1",
  nombre: "Calidad y baja de deuda",
  escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: null },
  visibilidad: "privada",
  declara_posiciones: null,
  destacable: false,
  estado: "borrador",
  cada_dia_1: "revisar",
  oculta: false,
  receta_id: null,
  opta_premio: false,
  creada: "2026-11-01",
  actualizada: "2026-11-01",
};

const SERIE_DIA: SerieCartera = {
  c: ["0", "1.2", "2.5"],
  s: ["0", "0.3", "0.8"],
  e: [],
  excluidas: [],
  d: ["2026-12-17", "2026-12-17", "2026-12-17"],
  t: ["09:30", "12:15", "16:00"],
  inicio: "2026-12-17",
};

const SERIE_ANO: SerieCartera = {
  c: ["0", "4.0", "6.9"],
  s: ["0", "2.0", "3.1"],
  e: ["0", "3.5", "5.2"],
  excluidas: [], t: [],
  d: ["2026-11-01", "2026-11-25", "2026-12-17"],
  inicio: "2026-11-01",
};

const SERIE_TOTAL: SerieCartera = {
  c: ["0", "1", "2.5"],
  s: ["0", "0.5", "1"],
  e: ["0", "0.4", "1.5"],
  excluidas: [], t: [],
  d: ["2026-12-15", "2026-12-16", "2026-12-17"],
  inicio: "2026-12-15",
};

const SERIE_SEMANA: SerieCartera = {
  c: ["0", "0.5", "1.1"],
  s: ["0", "0.1", "0.3"],
  e: ["0", "0.2", "0.6"],
  excluidas: [], t: [],
  d: ["2026-12-15", "2026-12-16", "2026-12-17"],
  inicio: "2026-12-15",
};

const CARTERA: CarteraResumen = {
  id: "c1", nombre: "Mi criterio", estrategia_id: "e1", empresas: 2, valor: "3700", dif: "1.0",
  rentabilidad: "6.9", dia_pct: "2.5", dia_fecha: "2026-12-17", contra_estrategia: true,
  posiciones: [
    { ticker: "NVDA", nombre: "Nvidia", precio: "180", hoy_pct: "1.8" },
    { ticker: "MSFT", nombre: "Microsoft", precio: "380", hoy_pct: "-0.4" },
  ],
};

const LISTA: ListaResumen = {
  id: "l1", nombre: "Para vigilar", empresas: 2, items: ["NVDA", "MSFT"], precios: [],
};

const RESUMEN: SeguimientoResumen = {
  carteras: [CARTERA],
  listas: [LISTA],
  cotizaciones_pendientes: false,
  hora_consulta: "10:30",
};

const DETALLE: CarteraDetalle = {
  id: "c1",
  nombre: "Mi criterio",
  estrategia_id: "e1",
  valor: "3700",
  hora_consulta: "10:30",
  dia_pct: "2.5",
  dia_fecha: "2026-12-17",
  posiciones: [
    {
      ticker: "NVDA", nombre: "Nvidia", acciones: "10", precio_medio: "150", precio: "180", valor: "1800",
      hoy_pct: "1.8", dia_pct: "1.8", total_pct: "20", peso: "48.6486", cerrada: false, movimientos: [],
      compras: [{ id: "co1", tipo: "compra", acciones: "10", precio: "150", fecha: "2026-11-12", origen: "manual" }],
    },
    {
      ticker: "MSFT", nombre: null, acciones: "5", precio_medio: "400", precio: "380", valor: "1900",
      hoy_pct: "-0.4", dia_pct: "-0.4", total_pct: "-5", peso: "51.3514", cerrada: false, movimientos: [],
      compras: [{ id: "co2", tipo: "compra", acciones: "5", precio: "400", fecha: "2026-11-12", origen: "manual" }],
    },
  ],
  serie: SERIE_TOTAL,
};

let raiz: Root;
let caja: HTMLDivElement;

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
    await Promise.resolve();
  });
}

async function esperar() {
  await flush();
  await flush();
}

function montarVista(cambios: Partial<VistaSeguimientoProps> = {}) {
  const props: VistaSeguimientoProps = {
    escritorio: true,
    estrategias: [ESTRATEGIA],
    avisar: vi.fn(),
    abrirNuevo: false,
    onCerrarNuevo: vi.fn(),
    ...cambios,
  };
  act(() => raiz.render(<VistaSeguimiento {...props} />));
  return props;
}

function fijarValor(input: HTMLInputElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  idiomaPrueba.valor = "es";
  reiniciarCapasParaTest();
  window.history.replaceState({}, "", "/");
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  estado.resumen = RESUMEN;
  estado.detalle = DETALLE;
  estado.serieSemana = SERIE_SEMANA;
  estado.llamar.mockReset();
  estado.buscar.mockReset();
  estado.buscar.mockImplementation(async (q: string) => {
    const ticker = String(q).toUpperCase();
    const nombres: Record<string, string> = { NVDA: "Nvidia", MSFT: "Microsoft" };
    return [{ ticker, nombre: nombres[ticker] ?? ticker, corto: nombres[ticker] ?? ticker, sector: null }];
  });
  estado.llamar.mockImplementation((ruta: string, opciones?: RequestInit) => {
    const metodo = (opciones?.method ?? "GET").toUpperCase();
    if (ruta === "/liga/yo/seguimiento") return Promise.resolve(estado.resumen);
    if (ruta === "/liga/yo/seguimiento/carteras/c1" && metodo === "GET") return Promise.resolve(estado.detalle);
    if (ruta.startsWith("/liga/yo/seguimiento/carteras/c1/serie")) {
      if (ruta.includes("per=dia")) return Promise.resolve(SERIE_DIA);
      if (ruta.includes("per=ano")) return Promise.resolve(SERIE_ANO);
      return Promise.resolve(ruta.includes("per=semana") ? estado.serieSemana : (estado.detalle as CarteraDetalle).serie);
    }
    if (ruta === "/liga/yo/seguimiento/carteras/c1/compras/co1" && (metodo === "PATCH" || metodo === "DELETE")) {
      return Promise.resolve({ ok: true });
    }
    if (ruta.includes("/coincidencias")) {
      return Promise.resolve(estado.coincidencias ?? {
        cartera_id: "c1",
        estrategia_id: "e1",
        estrategia_nombre: "Calidad",
        compartidas: [{ ticker: "NVDA", nombre: "Nvidia", acciones: "10", peso_cartera: "48.6", peso_estrategia: "50", precio: "180", hoy_pct: "1.8" }],
        solo_tuya: [{ ticker: "MSFT", nombre: "Microsoft", acciones: "5", peso_cartera: "51.4", peso_estrategia: null, precio: "380", hoy_pct: "-0.4" }],
        solo_estrategia: [{ ticker: "AAPL", nombre: "Apple", acciones: null, peso_cartera: null, peso_estrategia: "25", precio: "200", hoy_pct: "0.5" }],
      });
    }
    if (ruta === "/liga/seguimiento") return Promise.resolve([]);
    if (ruta.startsWith("/liga/yo/seguimiento/empresas/buscar")) {
      return estado.buscar(decodeURIComponent(ruta.split("q=")[1] ?? ""));
    }
    return Promise.resolve({ ok: true });
  });
});

afterEach(async () => {
  act(() => raiz.unmount());
  reiniciarCapasParaTest();
  caja.remove();
  limpiarPrivado();
  invalidar("borrador:nueva", "catalogo-ampliado", "portada", "ventana");
  await new Promise((r) => setTimeout(r, 0));
  vi.unstubAllGlobals();
});

describe("Mías con Seguimiento", () => {
  it("cambia de Estrategias a Seguimiento y pinta una lista única con filas de cartera y lista", async () => {
    act(() => raiz.render(<Mias />));
    await esperar();
    const botonVista = (texto: string) => [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === texto) as HTMLButtonElement | undefined;
    expect(botonVista("Estrategias")?.getAttribute("aria-pressed")).toBe("true");
    expect(caja.textContent).toContain("Todavía no tienes estrategias");

    act(() => botonVista("Seguimiento")!.click());
    await esperar();
    expect(botonVista("Seguimiento")?.getAttribute("aria-pressed")).toBe("true");
    const lista = caja.querySelector(".sg-lista")!;
    expect(lista).toBeTruthy();
    expect(lista.querySelectorAll(".lv-fila")).toHaveLength(2);
    expect(lista.querySelectorAll(".sg-tile")).toHaveLength(0);
    // La cartera lleva nombre, valor debajo y solo la diaria; la lista, solo la flecha de entrar.
    expect(lista.querySelectorAll(".sg-fila-dia-pct")).toHaveLength(1);
    expect(lista.querySelector(".sg-fila-dia-pct")?.textContent).toContain("+2,5");
    expect(lista.textContent).not.toMatch(/17 dic|hoy/i);
    expect(lista.querySelector(".sg-fila-total")).toBeNull();
    expect(lista.textContent).toContain("3.700,00");
    expect(lista.textContent).not.toContain("+6,9");
    expect(lista.textContent).not.toContain("vs ");
    // Primero la lista, luego «Nueva» y la hora de los precios al final.
    const orden = [...caja.querySelectorAll(".sg-lista, .sg-nueva, .sg-pie")].map((n) => n.classList[n.classList.length - 1]);
    expect(orden).toEqual(["sg-lista", "sg-nueva", "sg-hora"]);
    expect(lista.querySelectorAll(".sg-chev")).toHaveLength(1);
    expect(lista.querySelectorAll(".sg-fila-ico svg")).toHaveLength(2);
    expect(lista.textContent).toContain("Mi criterio");
    expect(lista.textContent).toContain("Para vigilar");
    expect(lista.textContent).not.toContain("2 empresas");
    // Pantallas limpias: ni «Lista ·» ni contadores que se ven de un vistazo.
    expect(lista.textContent).not.toContain("Lista ·");
    expect(caja.querySelector(".mi-cuenta")).toBeNull();
    expect(caja.textContent).toContain("Cotizaciones a las 10:30 de Nueva York.");
    expect(caja.querySelector(".sg-sec")).toBeNull();
    expect(caja.textContent).not.toContain("Carteras");
    expect(caja.textContent).not.toContain("Todavía no tienes estrategias");
  });
});

describe("VistaSeguimiento", () => {
  it("abre la cartera con Diario por defecto y cifras con color; Acumulado cambia de dato", async () => {
    montarVista();
    await esperar();
    const pagina = () => caja.querySelector(".sg-pag")!;
    const botonModo = (texto: string) => [...pagina().querySelectorAll(".sg-modpos button")]
      .find((b) => b.textContent?.trim() === texto) as HTMLButtonElement;
    expect(botonModo("Diario").getAttribute("aria-pressed")).toBe("true");
    expect(botonModo("Acumulado").getAttribute("aria-pressed")).toBe("false");
    const pildoras = () => [...pagina().querySelectorAll(".fi-lista-plana .lv-pildora")];
    // Las abiertas van por valor, mayor primero: MSFT (1900) antes que NVDA (1800).
    expect(pildoras().map((p) => p.textContent)).toEqual([
      expect.stringContaining("0,4"),
      expect.stringContaining("+1,8"),
    ]);
    expect(pildoras()[0]!.classList.contains("mal")).toBe(true);
    expect(pildoras()[1]!.classList.contains("bien")).toBe(true);

    act(() => botonModo("Acumulado").click());
    await flush();
    expect(botonModo("Diario").getAttribute("aria-pressed")).toBe("false");
    expect(botonModo("Acumulado").getAttribute("aria-pressed")).toBe("true");
    expect(pildoras().map((p) => p.textContent)).toEqual([
      expect.stringContaining("5,0"),
      expect.stringContaining("+20,0"),
    ]);
  });

  it("abre en 1D, enseña 1D 1S 1M 1A 5A TODO y cambia la cifra al periodo elegido", async () => {
    montarVista();
    await esperar();
    const rutasSerie = () => estado.llamar.mock.calls
      .map(([ruta]) => String(ruta)).filter((r) => r.includes("/serie"));
    expect(rutasSerie()).toEqual([
      expect.stringContaining("/carteras/c1/serie?per=dia"),
    ]);
    const pagina = caja.querySelector(".sg-pag")!;
    const botonesPeriodo = [...pagina.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")];
    expect(botonesPeriodo.map((b) => b.textContent)).toEqual(["1D", "1S", "1M", "1A", "5A", "TODO"]);
    for (const btn of botonesPeriodo) {
      expect(btn.getAttribute("aria-label") ?? "").toContain(btn.textContent?.trim() ?? "");
    }
    expect(botonesPeriodo[0]!.getAttribute("aria-pressed")).toBe("true");
    // En 1D con e vacío la estrategia muestra guion y no se dibuja su línea; S&P 500 sí.
    const filasComp = () => [...pagina.querySelectorAll(".sg-comp-fila")];
    expect(filasComp()).toHaveLength(2);
    expect(filasComp()[0]!.querySelector(".sg-comp-cif")?.textContent).toBe("-");
    expect(filasComp()[1]!.querySelector(".sg-comp-cif")?.textContent).toContain("+0,8");
    // Heroe: solo cifra y valor de la cartera.
    expect(pagina.querySelector(".sg-heroe .mi-cifra")?.textContent).toContain("+2,5");
    expect(pagina.querySelector(".sg-heroe-valor")?.textContent).toContain("3.700,00");
    expect(pagina.querySelector(".sg-heroe")?.classList.contains("bien")).toBe(true);

    // Al cambiar a 1S la cifra grande pasa al ultimo punto de la curva semanal.
    act(() => botonesPeriodo[1]!.click());
    await esperar();
    expect(rutasSerie()).toEqual([
      expect.stringContaining("/carteras/c1/serie?per=dia"),
      expect.stringContaining("/carteras/c1/serie?per=semana"),
    ]);
    expect(pagina.querySelector(".sg-heroe .mi-cifra")?.textContent).toContain("+1,1");
    expect(filasComp()[0]!.querySelector(".sg-comp-cif")?.textContent).toContain("+0,6");

    // Al cambiar a 1A la cifra grande pasa al ultimo punto de la curva anual.
    act(() => botonesPeriodo[3]!.click());
    await esperar();
    expect(pagina.querySelector(".sg-heroe .mi-cifra")?.textContent).toContain("+6,9");
    expect(filasComp()[0]!.querySelector(".sg-comp-cif")?.textContent).toContain("+5,2");

    // En TODO vuelve a usar la serie ya incluida en el detalle, sin pedirla de nuevo.
    const llamadasAntesTodo = rutasSerie().length;
    act(() => botonesPeriodo[5]!.click());
    await esperar();
    expect(rutasSerie()).toHaveLength(llamadasAntesTodo);
    expect(pagina.querySelector(".sg-heroe .mi-cifra")?.textContent).toContain("+2,5");
  });

  it("pide per=lustro para 5A y pinta la línea de la estrategia en 1D desde e", async () => {
    const impl = estado.llamar.getMockImplementation();
    estado.llamar.mockImplementation(async (ruta: unknown, init?: unknown) => {
      if (String(ruta).includes("/carteras/c1/serie?per=lustro")) return SERIE_ANO;
      if (String(ruta).includes("/carteras/c1/serie?per=dia")) {
        return { ...SERIE_DIA, e: ["0", "0.6", "1.4"] };
      }
      return impl?.(ruta, init);
    });
    montarVista();
    await esperar();
    const filaEstrategia = () => caja.querySelectorAll(".sg-comp-fila")[0]!;
    expect(filaEstrategia().querySelector(".sg-comp-cif")?.textContent).toContain("+1,4");
    expect(caja.querySelector(".mi-curva path.sg-linea.ref")).not.toBeNull();
    const boton5A = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")]
      .find((b) => b.textContent === "5A")!;
    act(() => boton5A.click());
    await esperar();
    expect(estado.llamar.mock.calls.some(([ruta]) =>
      String(ruta).includes("/carteras/c1/serie?per=lustro"))).toBe(true);
    expect(boton5A.getAttribute("aria-pressed")).toBe("true");
  });

  it("en la lista de posiciones va el valor debajo del nombre y Posiciones precede a Coincidencias", async () => {
    montarVista();
    await esperar();
    const filas = [...caja.querySelectorAll(".fi-lista-plana .fi-emp-fila")];
    const sub = (f: Element) => f.querySelector("small")?.textContent?.replace(/\u00A0/g, " ") ?? "";
    // Por valor: MSFT (1900) va antes que NVDA (1800).
    expect(sub(filas[0])).toContain("1.900,00");
    expect(sub(filas[1])).toContain("1.800,00");
    const pos = caja.querySelector(".sg-posiciones")!;
    const coin = caja.querySelector(".sg-coinc-btn")!;
    expect(Boolean(pos.compareDocumentPosition(coin) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it("pasar de lista a cartera invalida el detalle cacheado de esa cartera", async () => {
    montarVista({ escritorio: false });
    await esperar();
    const abrirCartera = () => [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Mi criterio")) as HTMLButtonElement;
    const llamadasDetalle = () => estado.llamar.mock.calls
      .filter(([ruta]) => ruta === "/liga/yo/seguimiento/carteras/c1").length;
    act(() => abrirCartera().click());
    await esperar();
    expect(llamadasDetalle()).toBeGreaterThan(0);
    const antes = llamadasDetalle();
    act(() => ([...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Volver")) as HTMLButtonElement).click());
    await esperar();
    act(() => ([...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Para vigilar")) as HTMLButtonElement).click());
    await esperar();
    act(() => (caja.querySelector("button[data-repone]") as HTMLButtonElement).click());
    await esperar();
    act(() => (caja.querySelector(".em-desk-acc button.sg-more, button.sg-more") as HTMLButtonElement).click());
    await esperar();
    act(() => (document.querySelector("button.sg-pasar") as HTMLButtonElement).click());
    await esperar();
    const dialogo = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
    const campo = (etiqueta: string) => [...dialogo.querySelectorAll("label")]
      .find((l) => l.textContent?.includes(etiqueta))?.querySelector("input") as HTMLInputElement;
    act(() => { fijarValor(campo("Acciones"), "10"); fijarValor(campo("Precio por acción"), "180"); });
    await flush();
    act(() => (dialogo.querySelector(".hoja-liga-acc.der") as HTMLButtonElement).click());
    await esperar();
    act(() => { dialogo.close(); });
    await esperar();
    act(() => ([...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Volver")) as HTMLButtonElement).click());
    await esperar();
    act(() => ([...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Volver")) as HTMLButtonElement).click());
    await esperar();
    act(() => abrirCartera().click());
    await esperar();
    expect(llamadasDetalle()).toBeGreaterThan(antes);
  });

  it("importar en una cartera existente invalida su detalle cacheado", async () => {
    montarVista({ escritorio: false });
    await esperar();
    const abrirCartera = () => [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Mi criterio")) as HTMLButtonElement;
    const llamadasDetalle = () => estado.llamar.mock.calls
      .filter(([ruta]) => ruta === "/liga/yo/seguimiento/carteras/c1").length;
    act(() => abrirCartera().click());
    await esperar();
    const antes = llamadasDetalle();
    expect(antes).toBeGreaterThan(0);
    act(() => ([...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Volver")) as HTMLButtonElement).click());
    await esperar();
    montarVista({ escritorio: false, abrirNuevo: true });
    await esperar();
    act(() => ([...document.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Importar operaciones")) as HTMLButtonElement).click());
    await esperar();
    const original = estado.llamar.getMockImplementation() as
      ((ruta: string, opciones?: RequestInit) => Promise<unknown>) | undefined;
    estado.llamar.mockImplementation((ruta: string, opciones?: RequestInit) => {
      if (ruta.includes("/importar/previsualizar")) {
        return Promise.resolve({
          separador: ";", codificacion: "utf-8-sig",
          filas_ok: [{ fila: 2, ticker: "NVDA", acciones: "10", precio: "172.4", fecha: "2026-11-12" }],
          filas_error: [], duplicadas: [], error: null,
        });
      }
      return ruta.includes("/importar")
        ? Promise.resolve({ cartera_id: "c1", importadas: 1, rechazadas: [] })
        : original!(ruta, opciones);
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({
        separador: ";", codificacion: "utf-8-sig",
        filas_ok: [{ fila: 2, ticker: "NVDA", acciones: "10", precio: "172.4", fecha: "2026-11-12" }],
        filas_error: [], duplicadas: [], error: null,
      }),
    })));
    const entrada = [...document.querySelectorAll('dialog.hoja-liga')]
      .map((d) => d.querySelector('input[type="file"]'))
      .find(Boolean) as HTMLInputElement;
    const fichero = new File(
      ["ticker;acciones;precio;fecha\nNVDA;10;172,4;2026-11-12"], "compras.csv", { type: "text/csv" },
    );
    Object.defineProperty(entrada, "files", { value: [fichero], configurable: true });
    await act(async () => {
      entrada.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((r) => setTimeout(r, 0));
    });
    await esperar();
    const dialogoImp = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.querySelector('input[type="file"]'))!;
    expect(dialogoImp.textContent).toContain("Destino");
    act(() => ([...dialogoImp.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Mi criterio")) as HTMLButtonElement).click());
    await flush();
    await act(async () => {
      (dialogoImp.querySelector(".hoja-liga-acc.der") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });
    await esperar();
    expect(llamadasDetalle()).toBeGreaterThan(antes);
  });

  it("borrar la cartera activa avisa de limpiar su identificador de la dirección", async () => {
    const alCambiar = vi.fn();
    montarVista({ escritorio: false, carteraInicial: "c1", onSeleccionCambio: alCambiar });
    await esperar();
    const opciones = [...caja.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => (b.getAttribute("aria-label") ?? "").includes("opciones"));
    expect(opciones).toBeTruthy();
    act(() => opciones!.click());
    await esperar();
    const dialogo = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
    const eliminar = [...dialogo.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Eliminar cartera")) as HTMLButtonElement;
    expect(eliminar).toBeTruthy();
    await act(async () => { eliminar.click(); await Promise.resolve(); });
    await esperar();
    expect(alCambiar).toHaveBeenCalledWith(null);
  });

  it("D5 sin sesiones cerradas dice cuándo empieza la curva", async () => {
    estado.detalle = {
      ...DETALLE,
      dia_pct: null,
      dia_fecha: null,
      serie: { c: [], s: [], e: [], excluidas: [], d: [], inicio: "2026-12-28" },
    };
    montarVista();
    await esperar();
    const btnTodo = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")]
      .find((b) => b.textContent?.trim() === "TODO")!;
    act(() => btnTodo.click());
    await esperar();
    expect(caja.textContent).toContain("Tu primera sesión cuenta desde el");
    expect(caja.textContent).toContain("diciembre");
    // Sin diaria ni curva se pinta guion sin flecha.
    expect(caja.querySelector(".sg-heroe .mi-cifra")?.textContent?.trim()).toBe("-");
    expect(caja.querySelector(".sg-heroe .mi-flecha")).toBeNull();
  });

  it("editar compra envía un PATCH con el precio nuevo y vuelve a pedir el detalle", async () => {
    montarVista();
    await esperar();
    const filaPosicion = [...caja.querySelectorAll("button.fi-emp-fila")]
      .find((b) => b.textContent?.includes("Nvidia")) as HTMLButtonElement;
    act(() => filaPosicion.click());
    await esperar();
    const filaCompra = caja.querySelector("button.sg-compra") as HTMLButtonElement;
    expect(filaCompra).toBeTruthy();
    act(() => filaCompra.click());
    await esperar();
    const dialogo = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
    expect(dialogo).toBeTruthy();
    const campos = dialogo.querySelectorAll("input");
    expect(campos).toHaveLength(3);
    const precio = campos[1] as HTMLInputElement;
    expect(precio.value).toBe("150");
    act(() => fijarValor(precio, "160"));
    await flush();
    const llamadasAntes = estado.llamar.mock.calls.length;
    await act(async () => {
      (dialogo.querySelector(".hoja-liga-acc.der") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });
    await esperar();
    const patch = estado.llamar.mock.calls.find(([ruta, opciones]) =>
      ruta === "/liga/yo/seguimiento/carteras/c1/movimientos/co1"
      && (opciones as RequestInit | undefined)?.method === "PATCH");
    expect(patch).toBeTruthy();
    expect(JSON.parse((patch![1] as RequestInit).body as string)).toMatchObject({ precio: "160" });
    const nuevas = estado.llamar.mock.calls.slice(llamadasAntes);
    expect(nuevas.some(([ruta, opciones]) =>
      ruta === "/liga/yo/seguimiento/carteras/c1"
      && ((opciones as RequestInit | undefined)?.method ?? "GET") === "GET")).toBe(true);
  });

  it("pinta el estado vacío sin carteras ni listas, con un botón para crear", async () => {
    estado.resumen = { carteras: [], listas: [], cotizaciones_pendientes: false, hora_consulta: "10:30" };
    montarVista({ escritorio: false });
    await esperar();
    expect(caja.textContent).toContain("Tu seguimiento");
    expect(caja.textContent).not.toContain("Crea una cartera con las acciones que");
    const boton = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Crear una cartera o una lista") as HTMLButtonElement;
    expect(boton).toBeTruthy();
    act(() => boton.click());
    await esperar();
    expect(document.body.textContent).toContain("¿Qué quieres crear?");
  });

  it("F1 desde una lista se puede añadir la empresa a una cartera", async () => {
    montarVista();
    await esperar();
    const botonLista = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Para vigilar")) as HTMLButtonElement;
    act(() => botonLista.click());
    await esperar();
    act(() => (caja.querySelector("button[data-repone]") as HTMLButtonElement).click());
    await esperar();
    act(() => (caja.querySelector(".em-desk-acc button.sg-more, button.sg-more") as HTMLButtonElement).click());
    await esperar();
    const botonPasar = document.querySelector<HTMLButtonElement>("button.sg-pasar")!;
    expect(botonPasar.getAttribute("aria-label")).toContain("Añadir a una cartera");
    act(() => botonPasar.click());
    await esperar();
    const dialogo = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
    expect(dialogo).toBeTruthy();
    expect(dialogo.textContent).toContain("Añadir posición");
    expect(dialogo.textContent).toContain("Mi criterio");
    const buscador = dialogo.querySelector('input[type="search"]') as HTMLInputElement;
    expect(buscador.value).toContain("Nvidia");
  });

  it("pinta el estado vacío de una cartera sin posiciones", async () => {
    estado.resumen = {
      carteras: [{ id: "c1", nombre: "Vacía", estrategia_id: null, empresas: 0, valor: "0", dif: null }],
      listas: [],
      cotizaciones_pendientes: false,
      hora_consulta: "10:30",
    };
    estado.detalle = {
      id: "c1", nombre: "Vacía", estrategia_id: null, valor: "0", hora_consulta: "10:30",
      posiciones: [], serie: { c: [], s: [], e: [], excluidas: [] },
    };
    montarVista({ escritorio: true });
    await esperar();
    expect(caja.textContent).toContain("Añade tu primera operación");
    expect(caja.querySelector(".mi-boton-pri")?.textContent).toContain("Registrar operación");
  });

  it("B3 estrategia sin serie avisa fuera de 1D y la cifra protagonista en 1D sigue siendo la diaria", async () => {
    estado.detalle = {
      ...DETALLE,
      dia_pct: "2.5",
      dia_fecha: "2026-12-17",
      serie: { c: ["0", "2.5"], s: ["0", "1"], e: [], excluidas: [] },
    };
    montarVista();
    await esperar();
    expect(caja.querySelector(".sg-heroe .mi-cifra")?.textContent).toContain("+2,5");
    expect(caja.querySelector(".sg-heroe .mi-unidad")?.textContent).toBe("%");
    expect(caja.querySelector(".sg-heroe")?.textContent).not.toMatch(/17 dic|hoy/i);
    const btnTodo = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")]
      .find((b) => b.textContent?.trim() === "TODO")!;
    act(() => btnTodo.click());
    await esperar();
    expect(caja.textContent).toContain("aún no tiene sesiones");
  });

  it("sin diaria muestra guion y ninguna flecha; posiciones usan dia_pct con mercado cerrado", async () => {
    estado.detalle = {
      ...DETALLE,
      dia_pct: null,
      dia_fecha: null,
      posiciones: [
        { ...DETALLE.posiciones[0]!, hoy_pct: null, dia_pct: "1.4" },
        { ...DETALLE.posiciones[1]!, hoy_pct: null, dia_pct: "-0.7" },
      ],
    };
    montarVista();
    await esperar();
    expect(caja.querySelector(".sg-heroe .mi-cifra")?.textContent?.trim()).toBe("-");
    expect(caja.querySelector(".sg-heroe .mi-flecha")).toBeNull();
    const pildoras = [...caja.querySelectorAll(".fi-lista-plana .lv-pildora")].map((p) => p.textContent);
    expect(pildoras).toEqual([expect.stringContaining("0,7"), expect.stringContaining("+1,4")]);
  });

  it("B23 detalle que falla muestra error con reintentar, no un vacío infinito", async () => {
    (estado as { detalle: unknown }).detalle = "Error feo de red";
    invalidar("seguimiento:cartera:c1", "seguimiento:serie:c1:dia");
    montarVista();
    await esperar();
    expect(caja.textContent).toContain("No hemos podido cargar tu seguimiento");
    expect(caja.textContent).not.toContain("Añade tu primera posición");
    const boton = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Reintentar"));
    expect(boton).toBeTruthy();
  });

  it("fracciones de menos de milésima se escriben con hasta 6 decimales en la posición", async () => {
    estado.detalle = {
      ...DETALLE,
      posiciones: [{
        ticker: "NVDA", nombre: "Nvidia", acciones: "0.0004", precio_medio: "150",
        valor: "0.06", hoy_pct: "1.8", total_pct: "20",
        compras: [{ id: "co1", acciones: "0.0004", precio: "150", fecha: "2026-11-12", origen: "manual" }],
      }],
    };
    montarVista();
    await esperar();
    act(() => (caja.querySelector("button.fi-emp-fila") as HTMLButtonElement).click());
    await esperar();
    expect(caja.textContent).toContain("0,0004 acciones");
    expect(caja.textContent).not.toContain("0 acciones");
  });

  it("B31 una sola acción se escribe en singular en la posición", async () => {
    estado.detalle = {
      ...DETALLE,
      posiciones: [{
        ticker: "NVDA", nombre: "Nvidia", acciones: "1", precio_medio: "150",
        valor: "180", hoy_pct: "1.8", total_pct: "20",
        compras: [{ id: "co1", acciones: "1", precio: "150", fecha: "2026-11-12", origen: "manual" }],
      }],
    };
    montarVista();
    await esperar();
    act(() => (caja.querySelector("button.fi-emp-fila") as HTMLButtonElement).click());
    await esperar();
    expect(caja.textContent).toContain("1 acción");
    expect(caja.textContent).not.toContain("1 acciones");
  });

  // A partir de aquí: borrados con deshacer (sin confirmación, envío a los 5 s).
  async function abrirLista() {
    const props = montarVista();
    await esperar();
    const botonLista = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Para vigilar")) as HTMLButtonElement;
    act(() => botonLista.click());
    await esperar();
    return props;
  }
  const filasEmpresa = () => [...caja.querySelectorAll<HTMLButtonElement>("button[data-repone]")];
  function quitarPrimera() {
    act(() => filasEmpresa()[0]!.click());
    act(() => (caja.querySelector(".em-desk-acc button.sg-more, button.sg-more") as HTMLButtonElement).click());
    act(() => document.querySelector<HTMLButtonElement>("button.sg-quita")!.click());
  }
  const botonDeshacer = () => [...caja.querySelectorAll("button")]
    .find((b) => b.textContent?.trim() === "Deshacer") as HTMLButtonElement | undefined;
  const llamadasBorrado = () => estado.llamar.mock.calls.filter(([ruta, opciones]) =>
    String(ruta).includes("/items/") && (opciones as RequestInit | undefined)?.method === "DELETE");
  async function microtareas() {
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  }
  async function avanzar(ms: number) {
    await act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); await Promise.resolve(); });
  }

  it("quitar una empresa colapsa la fila sin enviar nada y Deshacer la repone sin enviar nada", async () => {
    await abrirLista();
    expect(filasEmpresa()).toHaveLength(2);
    vi.useFakeTimers();
    try {
      quitarPrimera();
      await microtareas();
      // Sin confirmar y sin DELETE: solo el aviso con Deshacer, anunciado y enfocable.
      expect(llamadasBorrado()).toHaveLength(0);
      const aviso = botonDeshacer();
      expect(aviso).toBeTruthy();
      expect(aviso!.closest("[role='status']")).toBeTruthy();
      await avanzar(400);
      expect(filasEmpresa()).toHaveLength(1);
      expect(caja.textContent).not.toContain("Nvidia");
      act(() => aviso!.click());
      await microtareas();
      expect(filasEmpresa()).toHaveLength(2);
      expect(caja.textContent).toContain("Nvidia");
      await avanzar(6000);
      expect(llamadasBorrado()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("si no se deshace, el DELETE se envía a los 5 s y empezar otro borrado envía el anterior", async () => {
    await abrirLista();
    vi.useFakeTimers();
    try {
      quitarPrimera();
      await microtareas();
      await avanzar(400);
      // Empieza otro borrado: el primero debe salir ya, sin esperar sus 5 s.
      quitarPrimera();
      await microtareas();
      expect(llamadasBorrado()).toHaveLength(1);
      expect(String(llamadasBorrado()[0][0])).toContain("NVDA");
      await avanzar(400);
      await avanzar(5200);
      expect(llamadasBorrado()).toHaveLength(2);
      expect(String(llamadasBorrado()[1][0])).toContain("MSFT");
    } finally {
      vi.useRealTimers();
    }
  });

  it("al ocultar la pestaña, el borrado pendiente sale con keepalive aunque no haya pasado el plazo", async () => {
    const fetchEspia = vi.fn(async (url: unknown, init?: RequestInit) => {
      void url; void init;
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fetchEspia);
    try {
      await abrirLista();
      quitarPrimera();
      await microtareas();
      expect(fetchEspia).not.toHaveBeenCalled();
      act(() => { window.dispatchEvent(new Event("pagehide")); });
      await microtareas();
      const llamada = fetchEspia.mock.calls.find(([url]) => String(url).includes("/items/NVDA"));
      expect(llamada).toBeTruthy();
      expect(llamada![1]?.keepalive).toBe(true);
      expect(llamada![1]?.method).toBe("DELETE");
      expect(llamadasBorrado()).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("eliminar una compra desde su hoja la colapsa sin confirmar y Deshacer la repone; al vencer sí se envía", async () => {
    montarVista();
    await esperar();
    const filaPosicion = [...caja.querySelectorAll("button.fi-emp-fila")]
      .find((b) => b.textContent?.includes("Nvidia")) as HTMLButtonElement;
    act(() => filaPosicion.click());
    await esperar();
    act(() => (caja.querySelector("button.sg-compra") as HTMLButtonElement).click());
    await esperar();
    const dialogo = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
    const botonEliminar = [...dialogo.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Eliminar movimiento")) as HTMLButtonElement;
    const borradosCompra = () => estado.llamar.mock.calls.filter(([ruta, opciones]) =>
      String(ruta).includes("/movimientos/co1") && (opciones as RequestInit | undefined)?.method === "DELETE");
    vi.useFakeTimers();
    try {
      act(() => botonEliminar.click());
      await microtareas();
      // La hoja se cierra, la fila colapsa y no se envía nada todavía.
      expect([...document.querySelectorAll("dialog.hoja-liga")].every((d) => !d.hasAttribute("open"))).toBe(true);
      expect(borradosCompra()).toHaveLength(0);
      expect(botonDeshacer()).toBeTruthy();
      await avanzar(400);
      expect(caja.querySelector("button.sg-compra")).toBeNull();
      act(() => botonDeshacer()!.click());
      await microtareas();
      expect(caja.querySelector("button.sg-compra")).toBeTruthy();
      await avanzar(6000);
      expect(borradosCompra()).toHaveLength(0);
      // Segunda vez sin deshacer: a los 5 s sale el DELETE.
      act(() => (caja.querySelector("button.sg-compra") as HTMLButtonElement).click());
      await microtareas();
      const dialogo2 = [...document.querySelectorAll("dialog.hoja-liga")]
        .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
      const botonEliminar2 = [...dialogo2.querySelectorAll("button")]
        .find((b) => b.textContent?.includes("Eliminar movimiento")) as HTMLButtonElement;
      act(() => botonEliminar2.click());
      await microtareas();
      await avanzar(5200);
      expect(borradosCompra()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keepalive al cambiar de lista mantiene la fila oculta hasta responder y luego refresca el resumen", async () => {
    let resolverFetch!: (v: Response) => void;
    const fetchEspia = vi.fn((url: unknown, init?: RequestInit) => {
      void init;
      if (String(url).includes("/items/NVDA")) {
        return new Promise<Response>((r) => { resolverFetch = r; });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) } as Response);
    });
    vi.stubGlobal("fetch", fetchEspia);
    try {
      const props = await abrirLista();
      const botonVista = (texto: string) => [...caja.querySelectorAll("button")]
        .find((b) => b.textContent?.includes(texto)) as HTMLButtonElement;
      quitarPrimera();
      await microtareas();
      await new Promise((r) => setTimeout(r, 350));
      await microtareas();
      expect(filasEmpresa()).toHaveLength(1);
      const lecturasAntes = estado.llamar.mock.calls
        .filter(([ruta]) => ruta === "/liga/yo/seguimiento").length;
      act(() => botonVista("Mi criterio").click());
      await microtareas();
      await microtareas();
      expect(fetchEspia.mock.calls.some(([url]) => String(url).includes("/items/NVDA"))).toBe(true);
      act(() => botonVista("Para vigilar").click());
      await esperar();
      // La respuesta aun no ha llegado: la fila no debe reaparecer desde la caché vieja.
      expect(filasEmpresa()).toHaveLength(1);
      expect(caja.textContent).not.toContain("Nvidia");
      estado.resumen = {
        carteras: [CARTERA],
        listas: [{ ...LISTA, items: ["MSFT"], empresas: 1 }],
        hora_consulta: "10:30",
      };
      await act(async () => {
        resolverFetch({ ok: true, status: 200, json: async () => ({}) } as Response);
        await Promise.resolve();
      });
      await esperar();
      const lecturasDespues = estado.llamar.mock.calls
        .filter(([ruta]) => ruta === "/liga/yo/seguimiento").length;
      expect(lecturasDespues).toBeGreaterThan(lecturasAntes);
      expect(filasEmpresa()).toHaveLength(1);
      expect(caja.textContent).not.toContain("Nvidia");
      expect(props.avisar).toHaveBeenCalledWith("Empresa quitada");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keepalive que falla mantiene la fila oculta hasta responder y al fallar la repone con error", async () => {
    let resolverFetch!: (v: Response) => void;
    const fetchEspia = vi.fn(() => new Promise<Response>((r) => { resolverFetch = r; }));
    vi.stubGlobal("fetch", fetchEspia);
    try {
      const props = await abrirLista();
      quitarPrimera();
      await microtareas();
      await new Promise((r) => setTimeout(r, 350));
      await microtareas();
      expect(filasEmpresa()).toHaveLength(1);
      act(() => { window.dispatchEvent(new Event("pagehide")); });
      await microtareas();
      await microtareas();
      expect(fetchEspia).toHaveBeenCalled();
      expect(filasEmpresa()).toHaveLength(1);
      expect(props.avisar).not.toHaveBeenCalled();
      await act(async () => {
        resolverFetch({ ok: false, status: 500, json: async () => ({ detail: "fallo" }) } as Response);
        await Promise.resolve();
      });
      await esperar();
      expect(filasEmpresa()).toHaveLength(2);
      expect(caja.textContent).toContain("Nvidia");
      expect(props.avisar).toHaveBeenCalledWith("No se pudo guardar. Inténtalo de nuevo.", true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("el segundo borrado colapsa ya aunque el DELETE del primero vaya lento y no lo repone", async () => {
    await abrirLista();
    let resolverNvda!: (v: { ok: boolean }) => void;
    const promesaNvda = new Promise<{ ok: boolean }>((r) => { resolverNvda = r; });
    const original = estado.llamar.getMockImplementation()!;
    estado.llamar.mockImplementation((ruta: string, opciones?: RequestInit) => {
      const metodo = (opciones?.method ?? "GET").toUpperCase();
      if (metodo === "DELETE" && String(ruta).includes("/items/NVDA")) return promesaNvda;
      if (metodo === "DELETE" && String(ruta).includes("/items/MSFT")) return Promise.resolve({ ok: true });
      return (original as (r: string, o?: RequestInit) => Promise<unknown>)(ruta, opciones);
    });
    vi.useFakeTimers();
    try {
      quitarPrimera();
      await microtareas();
      await avanzar(400);
      expect(filasEmpresa()).toHaveLength(1);
      quitarPrimera();
      await microtareas();
      // Sin esperar al DELETE lento de NVDA, MSFT ya esta colapsando.
      expect(caja.querySelector(".sg-fila-colapsando")).toBeTruthy();
      expect(caja.textContent).not.toContain("Nvidia");
      await avanzar(400);
      expect(filasEmpresa()).toHaveLength(0);
      expect(caja.textContent).not.toContain("Nvidia");
      estado.resumen = {
        carteras: [CARTERA],
        listas: [{ ...LISTA, items: ["MSFT"], empresas: 1 }],
        hora_consulta: "10:30",
      };
      await avanzar(0);
      await act(async () => { resolverNvda({ ok: true }); await Promise.resolve(); });
      await avanzar(0);
      // NVDA salio bien: no reaparece y su fin no cancela el plazo de MSFT.
      expect(caja.textContent).not.toContain("Nvidia");
      expect(filasEmpresa()).toHaveLength(0);
      await avanzar(5200);
      expect(llamadasBorrado()).toHaveLength(2);
      expect(String(llamadasBorrado()[1][0])).toContain("MSFT");
    } finally {
      vi.useRealTimers();
    }
  });

  it("al cambiar a semana pide la serie semanal", async () => {
    montarVista();
    await esperar();
    const botones = () => [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")];
    expect(botones()[0]!.getAttribute("aria-pressed")).toBe("true");
    act(() => botones()[1]!.click());
    await esperar();
    expect(estado.llamar.mock.calls.some(([ruta]) =>
      String(ruta).includes("/carteras/c1/serie?per=semana"))).toBe(true);
    expect(botones()[1]!.getAttribute("aria-pressed")).toBe("true");
  });

  it("salir y volver a la cartera por la direccion la abre otra vez en 1D", async () => {
    const props = montarVista({ carteraInicial: "c1" });
    await esperar();
    const botones = () => [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")];
    act(() => botones()[3]!.click());
    await esperar();
    expect(botones()[3]!.getAttribute("aria-pressed")).toBe("true");
    act(() => raiz.render(<VistaSeguimiento {...props} carteraInicial={null} listaInicial="l1" />));
    await esperar();
    act(() => raiz.render(<VistaSeguimiento {...props} carteraInicial="c1" listaInicial={null} />));
    await esperar();
    expect(botones()[0]!.getAttribute("aria-pressed")).toBe("true");
  });

  it("en inglés los seis periodos se leen 1D 1W 1M 1Y 5Y ALL con su aria completo", async () => {
    idiomaPrueba.valor = "en";
    montarVista();
    await esperar();
    const botones = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")];
    expect(botones.map((b) => b.textContent)).toEqual(["1D", "1W", "1M", "1Y", "5Y", "ALL"]);
    expect(botones[4]!.getAttribute("aria-label")).toBe("5Y, last five years");
    expect(botones[5]!.getAttribute("aria-label")).toBe("ALL, full history");
  });

  it("al cambiar de periodo atenúa la curva previa y una respuesta tardía no sustituye la actual", async () => {
    const impl = estado.llamar.getMockImplementation()!;
    let resolverSemana!: (valor: unknown) => void;
    estado.llamar.mockImplementation((ruta: string, opciones?: RequestInit) => {
      if (String(ruta).includes("/carteras/c1/serie?per=semana")) {
        return new Promise((resolver) => { resolverSemana = resolver; });
      }
      if (String(ruta).includes("/carteras/c1/serie?per=mes")) {
        return Promise.resolve({
          ...SERIE_ANO, c: ["0", "2.0", "3.5"], s: ["0", "1.0", "1.5"], e: ["0", "2.0", "3.0"],
        });
      }
      return impl(ruta, opciones);
    });
    montarVista();
    await esperar();
    const botones = () => [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")];
    act(() => botones()[1]!.click());
    await flush();
    expect(typeof resolverSemana).toBe("function");
    expect(caja.querySelector(".mi-curva.atenuada")).not.toBeNull();
    act(() => botones()[2]!.click());
    await esperar();
    expect(botones()[2]!.getAttribute("aria-pressed")).toBe("true");
    const heroe = caja.querySelector(".sg-heroe .mi-cifra")?.textContent;
    expect(heroe).toContain("+3,5");
    await act(async () => {
      resolverSemana({ ...SERIE_SEMANA, c: ["0", "20", "50"], s: ["0", "1", "2"], e: ["0", "1", "2"] });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(botones()[2]!.getAttribute("aria-pressed")).toBe("true");
    expect(caja.querySelector(".sg-heroe .mi-cifra")?.textContent).toBe(heroe);
    expect(caja.querySelector(".mi-curva.atenuada")).toBeNull();
  });

  it("w2 los botones de periodo mantienen los seis rangos en un toque", async () => {
    const impl = estado.llamar.getMockImplementation();
    estado.llamar.mockImplementation(async (ruta: unknown, init?: unknown) =>
      String(ruta).includes("per=mes")
        ? { ...SERIE_SEMANA, c: ["0", "1.1"], s: ["0", "0.3"], e: ["0", "0.6"],
            d: ["2026-12-16", "2026-12-17"], inicio: "2026-12-16" }
        : impl?.(ruta, init));
    montarVista();
    await esperar();
    const botones = () => [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")];
    expect(botones()).toHaveLength(6);
    act(() => botones()[2]!.click());
    await esperar();
    expect(botones()[2]!.getAttribute("aria-pressed")).toBe("true");
    expect(botones()[5]!.getAttribute("aria-label")).toBe("TODO, todo el historial");
  });

  it("F7 la fila de coincidencias abre las tres listas frente a la estrategia", async () => {
    montarVista();
    await esperar();
    const filaCoin = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Coincidencias")) as HTMLButtonElement;
    expect(filaCoin).toBeTruthy();
    expect(filaCoin.textContent).toContain("1 en las dos");
    act(() => filaCoin.click());
    await esperar();
    expect(caja.textContent).toContain("En las dos");
    expect(caja.textContent).toContain("Nvidia");
    expect(caja.textContent).toContain("Solo en tu cartera");
    expect(caja.textContent).toContain("Solo en Calidad");
    expect(caja.textContent).toContain("no es una recomendación");
  });

  it("F3 registrar una venta envía el movimiento con tipo venta", async () => {
    montarVista();
    await esperar();
    const filaPosicion = [...caja.querySelectorAll("button.fi-emp-fila")]
      .find((b) => b.textContent?.includes("Nvidia")) as HTMLButtonElement;
    act(() => filaPosicion.click());
    await esperar();
    const botonRegistrar = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Registrar operación") as HTMLButtonElement;
    expect(botonRegistrar).toBeTruthy();
    act(() => botonRegistrar.click());
    await esperar();
    const dialogo = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
    expect(dialogo).toBeTruthy();
    const botonVenta = [...dialogo.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Venta") as HTMLButtonElement;
    expect(botonVenta).toBeTruthy();
    act(() => botonVenta.click());
    await flush();
    const campos = dialogo.querySelectorAll("input");
    act(() => fijarValor(campos[0] as HTMLInputElement, "4"));
    act(() => fijarValor(campos[1] as HTMLInputElement, "180"));
    await flush();
    await act(async () => {
      (dialogo.querySelector(".hoja-liga-acc.der") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });
    const envio = estado.llamar.mock.calls.find(([ruta, opciones]) =>
      ruta === "/liga/yo/seguimiento/carteras/c1/movimientos"
      && (opciones as RequestInit | undefined)?.method === "POST");
    expect(envio).toBeTruthy();
    expect(JSON.parse((envio![1] as RequestInit).body as string)).toMatchObject({
      tipo: "venta", ticker: "NVDA", acciones: "4", precio: "180",
    });
    // Drena el popstate que jsdom despacha tras cerrar la hoja del movimiento.
    await new Promise((r) => setTimeout(r, 20));
  });

  it("el estimado de venta en negativo lleva signo", async () => {
    montarVista();
    await esperar();
    const filaPosicion = [...caja.querySelectorAll("button.fi-emp-fila")]
      .find((b) => b.textContent?.includes("Nvidia")) as HTMLButtonElement;
    act(() => filaPosicion.click());
    await esperar();
    const botonRegistrar = [...caja.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Registrar operación") as HTMLButtonElement;
    act(() => botonRegistrar.click());
    await esperar();
    const dialogo = [...document.querySelectorAll("dialog.hoja-liga")]
      .find((d) => d.hasAttribute("open")) as HTMLDialogElement;
    const botonVenta = [...dialogo.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Venta") as HTMLButtonElement;
    act(() => botonVenta.click());
    await flush();
    const campos = dialogo.querySelectorAll("input");
    act(() => fijarValor(campos[0] as HTMLInputElement, "4"));
    act(() => fijarValor(campos[1] as HTMLInputElement, "100"));
    await flush();
    // 4 x (100 - 150) = −200: sin signo se leeria como ganancia, con menos real.
    expect(dialogo.textContent).toContain("\u2212200");
  });

  it("la hoja sin ticker fijo sabe las acciones disponibles del elegido", async () => {
    const caja2 = document.createElement("div");
    document.body.appendChild(caja2);
    const raiz2 = createRoot(caja2);
    act(() => {
      raiz2.render(
        <HojaMovimiento
          abierta
          onCerrar={vi.fn()}
          carteraId="c1"
          posiciones={DETALLE.posiciones}
          onAnadida={vi.fn()}
          onAvisar={vi.fn()}
        />,
      );
    });
    await esperar();
    const dialogoAbierto = () => [...document.querySelectorAll("dialog.hoja-liga")]
      .filter((d) => d.hasAttribute("open")).at(-1) as HTMLDialogElement;
    let dialogo = dialogoAbierto();
    expect(dialogo).toBeTruthy();
    const buscador = dialogo.querySelector("input") as HTMLInputElement;
    act(() => fijarValor(buscador, "NVDA"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    await esperar();
    await flush();
    dialogo = dialogoAbierto();
    const resultado = [...dialogo.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("NVDA")) as HTMLButtonElement;
    expect(resultado).toBeTruthy();
    act(() => resultado.click());
    await esperar();
    dialogo = dialogoAbierto();
    const botonVenta = [...dialogo.querySelectorAll("button")]
      .find((b) => b.textContent?.trim() === "Venta") as HTMLButtonElement;
    act(() => botonVenta.click());
    await flush();
    dialogo = dialogoAbierto();
    // El buscador sigue montado tras elegir: los campos son los de tipo texto.
    const campos = [...dialogo.querySelectorAll("input")].filter((i) => i.type === "text");
    act(() => fijarValor(campos[0] as HTMLInputElement, "99"));
    act(() => fijarValor(campos[1] as HTMLInputElement, "100"));
    await flush();
    expect(caja2.textContent).toContain("Solo tienes 10");
    act(() => raiz2.unmount());
    caja2.remove();
  });
});

describe("Seguimiento como páginas empujadas", () => {
  const boton = (texto: string) => [...caja.querySelectorAll("button")]
    .find((b) => b.textContent?.includes(texto)) as HTMLButtonElement;

  it("en móvil abre la cartera arriba y al volver deja la lista donde estaba", async () => {
    const desplazar = vi.fn();
    vi.stubGlobal("scrollTo", desplazar);
    vi.stubGlobal("scrollY", 320);
    montarVista({ escritorio: false });
    await esperar();
    expect(caja.querySelector(".sg-sub")).toBeNull();
    act(() => boton("Mi criterio").click());
    await esperar();
    expect(caja.querySelector(".sg-sub h1")?.textContent).toBe("Mi criterio");
    expect(desplazar).toHaveBeenLastCalledWith(0, 0);
    act(() => boton("Volver").click());
    await esperar();
    expect(desplazar).toHaveBeenLastCalledWith(0, 320);
  });

  it("la posición pinta el resultado en verde si gana y en rojo si pierde", async () => {
    montarVista({ escritorio: false });
    await esperar();
    act(() => boton("Mi criterio").click());
    await esperar();
    act(() => boton("NVDA").click());
    await esperar();
    expect(caja.querySelector(".sg-datos b.bien")?.textContent).toContain("+");
    act(() => boton("Volver").click());
    await esperar();
    act(() => boton("MSFT").click());
    await esperar();
    expect(caja.querySelector(".sg-datos b.mal")?.textContent).toContain("−");
  });

  it("cargando en escritorio reparte dos columnas con el selector y sin filas aún", () => {
    estado.llamar.mockImplementation(() => new Promise(() => {}));
    montarVista();
    expect(caja.querySelector(".mi-desk > .mi-maestro")).toBeTruthy();
    expect(caja.querySelector(".mi-desk > .mi-maestro .mi-esq-lista")).toBeNull();
    expect(caja.querySelector(".mi-desk > .mi-detalle .mi-esq-curva")).toBeNull();
    expect(caja.querySelector(".mi-detalle [role=\"status\"]")).toBeTruthy();
  });

  it("si falla la carga de un periodo muestra error con Reintentar en la grafica", async () => {
    const impl = estado.llamar.getMockImplementation();
    let intentosMes = 0;
    estado.llamar.mockImplementation(async (ruta: unknown, init?: unknown) => {
      if (String(ruta).includes("per=mes")) {
        intentosMes += 1;
        if (intentosMes === 1) return "Fallo temporal de red";
        return SERIE_SEMANA;
      }
      return impl?.(ruta, init);
    });
    montarVista();
    await esperar();
    const btnMes = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")]
      .find((b) => b.textContent?.trim() === "1M");
    expect(btnMes).toBeTruthy();
    act(() => btnMes!.click());
    await esperar();
    const graf = caja.querySelector(".mi-graf")!;
    expect(graf.querySelector(".mi-graf-esq")).toBeNull();
    expect(graf.textContent).toContain("Fallo temporal de red");
    const reintentar = [...graf.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent?.includes("Reintentar"));
    expect(reintentar).toBeTruthy();
    act(() => reintentar!.click());
    await esperar();
    expect(intentosMes).toBe(2);
    expect(graf.querySelector(".mi-curva-svg")).toBeTruthy();
  });

  it("en escritorio registrar e importar van en la cabecera de la cartera, una sola vez", async () => {
    montarVista();
    await esperar();
    const cabecera = caja.querySelector(".sg-barra")!;
    expect(cabecera.textContent).toContain("Registrar operación");
    expect(cabecera.textContent).toContain("Importar");
    const registrar = [...caja.querySelectorAll("button")]
      .filter((b) => b.textContent?.trim() === "Registrar operación");
    expect(registrar).toHaveLength(1);
    expect(caja.querySelector(".sg-fila-dia-pct")?.textContent).toContain("+2,5");
    expect(caja.querySelector(".sg-fila-total")).toBeNull();
    expect(caja.querySelector(".sg-lista")?.textContent).not.toContain("vs ");
    // La hora de los precios sale una sola vez, al pie de la lista.
    expect(caja.textContent?.split("de Nueva York.")).toHaveLength(2);
  });

  it("decide el signo despues de redondear para no pintar -0,0 ni +0,0", async () => {
    estado.resumen = {
      ...RESUMEN,
      carteras: [{ ...CARTERA, dia_pct: "-0.0300" }],
    };
    estado.detalle = {
      ...DETALLE,
      dia_pct: "-0.0300",
      posiciones: [
        { ...DETALLE.posiciones[0]!, hoy_pct: "-0.0300", dia_pct: "-0.0300" },
        { ...DETALLE.posiciones[1]!, hoy_pct: "0.0200", dia_pct: "0.0200" },
      ],
    };
    montarVista();
    await esperar();
    expect(caja.querySelector(".sg-heroe .mi-cifra")?.textContent?.trim()).toBe("0,0%");
    expect(caja.querySelector(".sg-fila-dia-pct")?.textContent?.replace(/\u00A0/g, " ")).toBe("0,0 %");
    const pildoras = [...caja.querySelectorAll(".fi-lista-plana .lv-pildora")]
      .map((p) => p.textContent?.replace(/\u00A0/g, " "));
    expect(pildoras).toEqual(["0,0 %", "0,0 %"]);
    expect(caja.querySelector(".sg-heroe")?.textContent).not.toMatch(/[+\-\u2212]0,0/);
    // En 1D con estrategia enlazada la linea del S&P 500 va discontinua.
    expect(caja.querySelector(".mi-curva path.sg-linea.indice")).toBeTruthy();
  });

  it("muestra dinero ganado o perdido en lista, heroe y posiciones y lo oculta al arrastrar", async () => {
    estado.resumen = {
      ...RESUMEN,
      carteras: [{ ...CARTERA, dia_usd: "90.25" }],
    };
    estado.detalle = {
      ...DETALLE,
      dia_usd: "90.25",
      posiciones: [
        { ...DETALLE.posiciones[0]!, dia_usd: "31.82" },
        { ...DETALLE.posiciones[1]!, dia_usd: "-0.004" },
      ],
    };
    const impl = estado.llamar.getMockImplementation();
    estado.llamar.mockImplementation(async (ruta: unknown, init?: unknown) => {
      if (String(ruta).includes("per=dia")) return { ...SERIE_DIA, ganancia: "90.25" };
      if (String(ruta).includes("per=semana")) return { ...SERIE_SEMANA, ganancia: "-42.50" };
      if (String(ruta).includes("per=mes")) return { ...SERIE_SEMANA, ganancia: null };
      return impl?.(ruta, init);
    });
    montarVista();
    await esperar();
    // Lista: dia_usd bajo el % diario.
    expect(caja.querySelector(".sg-lista .sg-fila-usd")?.textContent?.replace(/\u00A0/g, " ")).toBe("+90,25 $");
    expect(caja.querySelector(".sg-lista .sg-fila-usd")?.classList.contains("bien")).toBe(true);
    // Heroe en 1D: ganancia positiva en color.
    const ganHero = () => caja.querySelector(".sg-heroe-ganancia");
    expect(ganHero()?.textContent?.replace(/\u00A0/g, " ")).toBe("+90,25 $");
    expect(ganHero()?.classList.contains("bien")).toBe(true);
    // Posiciones en Diario: MSFT redondea a 0,00 neutro sin signo; NVDA +31,82 en verde.
    const usds = () => [...caja.querySelectorAll(".fi-lista-plana .sg-fila-usd")]
      .map((el) => ({ txt: el.textContent?.replace(/\u00A0/g, " "), bien: el.classList.contains("bien"), mal: el.classList.contains("mal") }));
    expect(usds()).toEqual([
      { txt: "0,00 $", bien: false, mal: false },
      { txt: "+31,82 $", bien: true, mal: false },
    ]);
    // Al arrastrar en la grafica se oculta el dinero sin desmontarlo.
    const grafico = caja.querySelector(".mi-curva-svg") as HTMLElement;
    grafico.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 176, width: 320, height: 176, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    act(() => { grafico.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 160 })); });
    expect(ganHero()?.classList.contains("oculta")).toBe(true);
    act(() => { grafico.dispatchEvent(new MouseEvent("pointerup", { bubbles: true })); });
    expect(ganHero()?.classList.contains("oculta")).toBe(false);
    // Acumulado usa el resultado de la posicion (MSFT: 1900-2000=-100; NVDA: 1800-1500=+300).
    const btnAcum = [...caja.querySelectorAll<HTMLButtonElement>(".sg-modpos button")]
      .find((b) => b.textContent?.trim() === "Acumulado")!;
    act(() => btnAcum.click());
    await flush();
    expect(usds()).toEqual([
      { txt: "\u2212100,00 $", bien: false, mal: true },
      { txt: "+300,00 $", bien: true, mal: false },
    ]);
    // Semana muestra ganancia negativa; Mes con null no pinta nodo.
    const btnSem = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")]
      .find((b) => b.textContent?.trim() === "1S")!;
    act(() => btnSem.click());
    await esperar();
    expect(ganHero()?.textContent?.replace(/\u00A0/g, " ")).toBe("\u221242,50 $");
    expect(ganHero()?.classList.contains("mal")).toBe(true);
    const btnMes = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodos .fi-periodo-btn")]
      .find((b) => b.textContent?.trim() === "1M")!;
    act(() => btnMes.click());
    await esperar();
    expect(ganHero()).toBeNull();
  });
});
