// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "@vennett/textos/messages/es/admin.json";
import common from "@vennett/textos/messages/es/common.json";
import panel from "@vennett/textos/messages/es/panelAgente.json";
import pantallas from "@vennett/textos/messages/es/pantallas.json";

vi.mock("@/lib/liga/supabase", () => ({ tokenSesion: vi.fn().mockResolvedValue({ token: "jwt", aal: "aal2", uid: "u" }) }));
// La cartera de IBKR la sirve el backend de Vennett, no el agente.
const CARTERA = { synced_at: null, total_value: "8000", total_unrealized_pnl: "-12.5", positions: [
  { ticker: "VWCE", description: "", asset_class: "STK", currency: "USD", quantity: "41", avg_cost: "120", price: "132.4", value: "5428.4", unrealized_pnl: "612.1", live: true }] };
vi.mock("@/lib/api", () => ({ getPersonal: vi.fn(), syncPersonal: vi.fn() }));
import { getPersonal, syncPersonal } from "@/lib/api";
import AgenteRaiz from "./AgenteRaiz";
import { DetalleInforme } from "./VistaInformes";
import { Grafica, indiceCursor, serieComun, ventaja } from "./Grafica";
import VistaAgente from "./VistaAgente";
import VistaControl, { usoDelTope } from "./VistaControl";
import { estadoDelAgente, fechaMaximoConocida, proximoDespertar } from "./VistaHoy";
import { seccionDe, vistaDe } from "./vistas";
import Decisiones from "./Decisiones";
import { presentacionesDe, TareasDelDia } from "./Dia";
import Fuentes from "./Fuentes";
import { urlSegura } from "./formato";
import { contextoSesion, sesionDe, type Textos } from "./lienzo";
import Seguimiento from "./Seguimiento";
import { subDecision, tituloDecision } from "./textos";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function () { this.open = true; };
if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () { this.open = false; };

let raiz: Root | undefined;
let caja: HTMLDivElement;
const mensajes = { ...admin, ...common, ...panel, ...pantallas };

async function pintar(nodo: React.ReactNode) {
  caja = document.createElement("div");
  document.body.append(caja);
  raiz = createRoot(caja);
  await act(async () => { raiz!.render(<NextIntlClientProvider locale="es" messages={mensajes}>{nodo}</NextIntlClientProvider>); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  return caja;
}
const json = (c: unknown, estado = 200) => new Response(JSON.stringify(c), { status: estado });
const textoDe = (el: Element) => el.textContent ?? "";
function boton(texto: string): HTMLButtonElement {
  const b = [...document.querySelectorAll("button")].find(x => textoDe(x).includes(texto));
  if (!b) throw new Error(`sin botón ${texto}`);
  return b as HTMLButtonElement;
}

const HOY_VACIO = {
  estado: { parada: false, parada_motivo: null, modo: "normal", ia_activa: false, sombra: true },
  cartera: { caja: "5000", valor_total: "5000", valor_maximo: "5000", caida_desde_maximo: "0", posiciones: [] },
  serie: [{ fecha: "2026-11-14", valor_total: "5000", valor_maximo: "5000" }],
  ultima_decision: null, decisiones_total: 0, dia: "2026-11-15", dia_anterior: null, eventos: [], despertares: [],
};
const DIA_VACIO = { fecha: "2026-11-15", programa: [], ejecuciones: [], eventos: [], decisiones: [], ordenes_ejecutadas: 0 };
const SIN_CICLO = { ciclo: null, en_curso: false, decision_id: null, items: [] };
/** El servicio del agente para Hoy: cada ruta con su forma. */
const rutasHoy = (url: string) => json(url.includes("/v1/dia/") ? DIA_VACIO : url.includes("/v1/ciclo/") ? SIN_CICLO
  : url.includes("/v1/informes") ? { items: [] } : HOY_VACIO);
const AGENTE_VACIO = {
  filosofia: null, versiones: [], lecciones: [], fichas: [], seguimiento: [],
  gasto_mes: { por_tipo: [{ tipo: "ia", coste_usd: "1.84" }], total_usd: "1.84", tope_usd: "10" },
};
const CONTROL = { parada: false, motivo: null, modo: "papel", actualizado_en: null, actualizado_por: null, ia_activa: false, sombra: true, mejora: null, revertible: false };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_AGENTE_API_URL", "https://agente.test");
  vi.mocked(getPersonal).mockResolvedValue(CARTERA as never);
  try { window.localStorage.clear(); } catch { /* sin almacenamiento */ }
});
afterEach(() => {
  if (raiz) act(() => raiz!.unmount());
  raiz = undefined; caja?.remove(); document.body.innerHTML = "";
  vi.unstubAllEnvs(); vi.unstubAllGlobals();
});

describe("Alpha: Hoy", () => {
  it("el agente sin IA enseña estados vacíos reales, sin datos de ejemplo", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => rutasHoy(url)));
    const v = await pintar(<AgenteRaiz />);
    const t = textoDe(v);
    expect(t).toContain("En sombra");
    expect(t).not.toContain("Activo");
    expect(t).toContain("Vigila con código; todavía no decide");
    expect(t).toContain("Sin posiciones todavía");
    expect(t).toContain("Sin decisiones todavía");
    expect(t).toContain("Todas las decisiones");
    expect(t).toContain("Ver en vivo");
    expect(t).not.toContain("puntos frente al S&P");
    expect(t).not.toMatch(/TSM|KNSL|HRMY/);
    await act(async () => { boton("Diario").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    await act(async () => { boton("Días").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const enDiario = textoDe(v);
    expect(enDiario).toContain("Registro del día");
    expect(enDiario).toContain("Sin tareas este día");
    expect(enDiario).toContain("Ahora no está pensando; repite la última");
  });

  it("sin URL o con la API caída, muestra «El agente no está disponible» y reintenta", async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError("x")).mockImplementation(async (url: string) => rutasHoy(url));
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    expect(textoDe(v)).toContain("El agente no está disponible");
    await act(async () => { boton("Reintentar").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(String(f.mock.calls[1][0])).toBe("https://agente.test/v1/hoy");
    expect(textoDe(v)).toContain("En sombra");
  });

  it("sin la variable de URL no ofrece reintento", async () => {
    vi.stubEnv("NEXT_PUBLIC_AGENTE_API_URL", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    expect(textoDe(v)).toContain("El agente no está disponible");
    expect([...v.querySelectorAll("button")].some(b => textoDe(b) === "Reintentar")).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("con posiciones muestra peso y rentabilidad; el estado de parada manda", () => {
    expect(estadoDelAgente({ parada: true, parada_motivo: "x", modo: "parada", ia_activa: true, sombra: true }).titulo).toBe("parado");
    expect(estadoDelAgente({ parada: false, parada_motivo: null, modo: "pausa", ia_activa: true, sombra: true }).titulo).toBe("pausa");
    expect(estadoDelAgente({ parada: false, parada_motivo: null, modo: "normal", ia_activa: true, sombra: false }).titulo).toBe("activo");
    expect(estadoDelAgente({ parada: false, parada_motivo: null, modo: "normal", ia_activa: true, sombra: true }).titulo).toBe("sombra");
  });

  it("cambiar de vista pide Informes y enseña «Sin informes todavía»", async () => {
    const f = vi.fn().mockImplementation(async (url: string) => rutasHoy(url));
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { boton("Diario").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    await act(async () => { boton("Informes").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(textoDe(v)).toContain("Sin informes todavía");
    expect(f.mock.calls.some(c => String(c[0]).includes("/v1/informes"))).toBe(true);
  });

  it("la navegación nueva enseña las cinco secciones y Sistema abre el Control de siempre", async () => {
    const seg = { fecha_precios: null, columnas: "ticker last_close rsi14 drawdown_from_1y_high%", filas: [], sin_precios: [], fecha_fundamentales: null, lista: [] };
    const f = vi.fn().mockImplementation(async (url: string) =>
      url.includes("/v1/control") ? json(CONTROL)
      : url.includes("/v1/seguimiento") ? json(seg)
      : url.includes("/v1/agente") ? json(AGENTE_VACIO)
      : url.includes("/v1/decisiones") ? json({ items: [], siguiente: null })
      : rutasHoy(url));
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    for (const nombre of ["Ahora", "Diario", "Tesis", "Mente", "Sistema"]) {
      expect([...v.querySelectorAll("button")].some(b => textoDe(b).trim() === nombre)).toBe(true);
    }
    await act(async () => { boton("Tesis").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    await act(async () => { boton("Seguimiento").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const lupa = [...document.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === "Buscar empresa")!;
    await act(async () => { lupa.click(); });
    expect(v.querySelector("input")).not.toBeNull();
    await act(async () => { boton("Sistema").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(textoDe(v)).toContain("Parar a Alpha");
    expect(f.mock.calls.some(c => String(c[0]).endsWith("/v1/control"))).toBe(true);
  });

  it("sin serie_spy la curva sigue sola; con ella enseña la ventaja frente al S&P en la misma fecha", async () => {
    const hoySpy = {
      ...HOY_VACIO,
      estado: { ...HOY_VACIO.estado, ia_activa: true },
      serie: [
        { fecha: "2026-11-12", valor_total: "100", valor_maximo: "100" },
        { fecha: "2026-11-13", valor_total: "110", valor_maximo: "110" },
      ],
      serie_spy: [
        { fecha: "2026-11-12", valor_total: "50", valor_maximo: "50" },
        { fecha: "2026-11-13", valor_total: "52.5", valor_maximo: "52.5" },
        { fecha: "2026-11-14", valor_total: "99", valor_maximo: "99" },
      ],
      despertares: [{ fecha: "2999-01-01", tarea: "despertar", hora: "2999-01-01T15:30:00Z" }],
    };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) =>
      json(url.includes("/v1/hoy") ? hoySpy : url.includes("/v1/dia/") ? DIA_VACIO : url.includes("/v1/ciclo/") ? SIN_CICLO : HOY_VACIO)));
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("puntos frente al S&P 500");
    expect(t).toContain("en Nueva York");
    expect(t).toContain("en Madrid");
  });

  it("Hoy enseña la última revisión sin novedad y sigue enlazando la última decisión", async () => {
    const revision = { fecha: "2026-12-28", tipo: "sin_novedad", decision_id: null, informe_id: 12, titulo: "Cierre del 2026-12-28: sin novedad" };
    const decision = { id: 7, fecha: "2026-12-24", tipo: "nada", sombra: false, veredicto: "aprobada", razonamiento: "r",
      creado: "2026-12-24T23:00:00Z", operaciones: [] };
    const hoy = { ...HOY_VACIO, ultima_decision: decision, ultima_revision: revision, decisiones_total: 1 };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => json(
      String(url).includes("/v1/informes") ? { items: [] }
        : String(url).includes("/v1/hoy") ? hoy
          : String(url).includes("/v1/ciclo/") ? SIN_CICLO
            : String(url).includes("/v1/dia/") ? DIA_VACIO : HOY_VACIO)));
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("Revisión del cierre");
    expect(t).toContain("Sin novedad");
    expect(t).toContain("24 dic");
    expect(v.querySelector('a[href="/admin/alpha/informes/12"]')).toBeTruthy();
    expect(v.querySelector('a[href="/admin/alpha/decisiones/7"]')).toBeTruthy();
  });

  it("las direcciones antiguas caen en su sección nueva y lo desconocido en Ahora", () => {
    expect(vistaDe("hoy")).toBe("ahora");
    expect(vistaDe("informes")).toBe("diario");
    expect(vistaDe("agente")).toBe("mente");
    expect(vistaDe("control")).toBe("sistema");
    expect(seccionDe("tesis")).toBe("tesis");
    expect(seccionDe(undefined)).toBe("ahora");
    expect(seccionDe("inventado")).toBe("ahora");
  });
});

describe("Alpha: tu cartera de IBKR en Hoy", () => {
  it("enseña valor, P&L y posiciones con el formato común y sincroniza a petición", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => rutasHoy(url)));
    vi.mocked(syncPersonal).mockResolvedValue({ ...CARTERA, total_value: "8100", synced: 1 } as never);
    const v = await pintar(<AgenteRaiz />);
    const t = textoDe(v);
    expect(t).toContain("Tu cartera de IBKR · solo lectura");
    expect(t).toMatch(/8\.000,00\s\$/);
    expect(t).toMatch(/−12,50\s\$/);
    expect(t).toContain("VWCE");
    expect(t).toContain("el agente no la ve ni la toca");
    await act(async () => { boton("Sincronizar desde IBKR").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(syncPersonal).toHaveBeenCalledTimes(1);
    expect(textoDe(v)).toMatch(/8\.100,00\s\$/);
  });

  it("apagada en Control, Hoy no la pide ni la enseña", async () => {
    window.localStorage.setItem("vennett.alphagentic.ibkrEnHoy", "0");
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => rutasHoy(url)));
    const v = await pintar(<AgenteRaiz />);
    expect(textoDe(v)).not.toContain("Tu cartera de IBKR");
    expect(getPersonal).not.toHaveBeenCalled();
  });
});

describe("Alpha: gráfica", () => {
  it("con un solo día pinta un único punto y ningún trazo", async () => {
    const v = await pintar(<Grafica serie={[{ fecha: "2026-11-14", valor_total: "5000", valor_maximo: "5000" }]} />);
    expect(v.querySelectorAll("svg circle")).toHaveLength(1);
    expect(v.querySelector("svg path")).toBeNull();
    expect(textoDe(v)).toContain("Primer día");
  });

  it("con varios días traza la línea y el cursor sigue el dedo", async () => {
    const serie = ["2026-11-12", "2026-11-13", "2026-11-14"].map((fecha, i) => ({ fecha, valor_total: String(5000 + i * 100), valor_maximo: "5200" }));
    const v = await pintar(<Grafica serie={serie} />);
    expect(v.querySelector("svg path")).not.toBeNull();
    const g = v.querySelector<HTMLElement>('[data-testid="pa-grafica"]')!;
    g.getBoundingClientRect = () => ({ left: 0, width: 360, top: 0, height: 200, right: 360, bottom: 200, x: 0, y: 0, toJSON() {} });
    await act(async () => { g.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 0 })); });
    expect(textoDe(v)).toContain("5000".length ? "5.000,00" : "");
  });

  it("serieComun solo guarda las fechas de las dos series y ventaja mide la diferencia", () => {
    const serie = [
      { fecha: "2026-11-12", valor_total: "100", valor_maximo: "100" },
      { fecha: "2026-11-13", valor_total: "110", valor_maximo: "110" },
      { fecha: "2026-11-14", valor_total: "121", valor_maximo: "121" },
    ];
    const spy = [
      { fecha: "2026-11-13", valor_total: "52.5", valor_maximo: "52.5" },
      { fecha: "2026-11-14", valor_total: "55", valor_maximo: "55" },
    ];
    const comun = serieComun(serie, spy);
    expect(comun.map(p => p.fecha)).toEqual(["2026-11-13", "2026-11-14"]);
    // Alpha +10 % frente a S&P +4,76 % entre las dos fechas comunes.
    expect(ventaja(comun)).toBeCloseTo(5.238, 2);
    expect(serieComun(serie, undefined)).toEqual([]);
    expect(ventaja([])).toBeNull();
  });

  it("con S&P traza dos líneas y etiqueta los dos extremos; sin fechas comunes vuelve a una", async () => {
    const serie = ["2026-11-12", "2026-11-13"].map((fecha, i) => ({ fecha, valor_total: String(100 + i * 10), valor_maximo: "110" }));
    const spy = ["2026-11-12", "2026-11-13"].map((fecha, i) => ({ fecha, valor_total: String(50 + i * 2.5), valor_maximo: "52.5" }));
    const v = await pintar(<Grafica serie={serie} serieSpy={spy} />);
    expect(v.querySelectorAll("svg path")).toHaveLength(2);
    expect(textoDe(v)).toContain("Alpha");
    expect(textoDe(v)).toContain("S&P");
    const sinComun = await pintar(<Grafica serie={serie} serieSpy={[{ fecha: "2026-01-01", valor_total: "1", valor_maximo: "1" }]} />);
    expect(sinComun.querySelectorAll("svg path")).toHaveLength(1);
  });

  it("proximoDespertar elige el futuro más cercano y ninguno si todo pasó", () => {
    const ds = [
      { fecha: "2026-11-16", tarea: "despertar", hora: "2026-11-16T22:30:00Z" },
      { fecha: "2026-11-16", tarea: "preparacion", hora: "2026-11-16T21:00:00Z" },
      { fecha: "2026-11-17", tarea: "despertar", hora: "2026-11-17T22:30:00Z" },
    ];
    expect(proximoDespertar(ds, Date.parse("2026-11-16T21:30:00Z"))?.hora).toBe("2026-11-16T22:30:00Z");
    expect(proximoDespertar(ds, Date.parse("2027-01-01T00:00:00Z"))).toBeNull();
  });

  it("indiceCursor limita el índice y descuenta la franja de etiquetas", () => {
    expect(indiceCursor(-50, 0, 360, 5)).toBe(0);
    expect(indiceCursor(999, 0, 360, 5)).toBe(4);
    expect(indiceCursor(148, 0, 360, 5)).toBe(2);
    expect(indiceCursor(10, 0, 0, 5)).toBe(0);
    expect(indiceCursor(10, 0, 360, 1)).toBe(0);
  });
});

describe("Alpha: Control", () => {
  const servicio = (extra?: (url: string, init?: RequestInit) => Response | undefined) => vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    const r = extra?.(url, init);
    if (r) return r;
    return json(url.endsWith("/v1/control") ? CONTROL : AGENTE_VACIO);
  });

  it("enseña modo Papel, IA y sombra solo en lectura y el gasto frente al tope", async () => {
    vi.stubGlobal("fetch", servicio());
    const v = await pintar(<VistaControl />);
    const t = textoDe(v);
    expect(t).toContain("Papel");
    expect(t).toContain("Modo Papel, IA apagada");
    expect(t).toContain("Sombra");
    expect(t).toContain("Decide pero no opera");
    expect(t).not.toContain("0,50");
    expect(t).toMatch(/Puede gastar[^.]*al mes\./);
    expect(t).not.toMatch(/Puede gastar[^.]*al día/);
    expect(t).toContain("1,84");
    expect(t).toContain("de 10,00");
    expect(v.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("18");
    // El único interruptor de Sistema es el de IBKR.
    const interruptores = v.querySelectorAll('[role="switch"]');
    expect(interruptores).toHaveLength(1);
    expect(interruptores[0].closest("li")?.textContent).toContain("Enseñar tu cartera en Hoy");
  });

  it("el interruptor de IBKR guarda la preferencia y Hoy deja de enseñar la cartera", async () => {
    vi.stubGlobal("fetch", servicio());
    const v = await pintar(<VistaControl />);
    const sw = v.querySelector('[role="switch"]') as HTMLButtonElement;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await act(async () => { sw.click(); });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(window.localStorage.getItem("vennett.alphagentic.ibkrEnHoy")).toBe("0");
  });

  it("parar pide el motivo en su hoja y solo manda al mantener pulsado", async () => {
    const f = servicio((url, init) => init?.method === "POST" ? json({ ...CONTROL, parada: true, motivo: "revisión" }) : undefined);
    vi.stubGlobal("fetch", f);
    const v = await pintar(<VistaControl />);
    await act(async () => { boton("Parar a Alpha").click(); });
    const dialogo = document.querySelector("dialog")!;
    const mantener = [...dialogo.querySelectorAll("button")].find(b => textoDe(b).includes("Mantén pulsado para parar")) as HTMLButtonElement;
    expect(mantener).toBeTruthy();
    expect(f.mock.calls.some(c => c[1]?.method === "POST")).toBe(false);
    const campo = dialogo.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(campo, "revisión");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { mantener.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const post = f.mock.calls.find(c => c[1]?.method === "POST")!;
    expect(String(post[0])).toBe("https://agente.test/v1/control/parada");
    expect(JSON.parse(post[1].body)).toEqual({ parada: true, motivo: "revisión" });
    expect(textoDe(v)).toContain("Reanudar");
    expect(textoDe(v)).toContain("revisión");
  });

  it("sin cambio de filosofía ni adopción no enseña el grupo de filosofía", async () => {
    vi.stubGlobal("fetch", servicio());
    const v = await pintar(<VistaControl />);
    expect(textoDe(v)).not.toContain("Cambio en prueba");
    expect(textoDe(v)).not.toContain("Volver a la versión anterior");
  });

  it("enseña el cambio propuesto en Mente y vuelve a la versión anterior tras confirmar", async () => {
    const conPrueba = { ...CONTROL, revertible: true, mejora: { id: 1, estado: "en_sombra", hipotesis: "Más paciencia", sombra_desde: "2026-11-17", sombra_hasta: "2026-12-01" } };
    const agenteConFilosofia = {
      ...AGENTE_VACIO,
      filosofia: { version: 2, contenido: "## Reglas\n- Una regla" },
      versiones: [
        { version: 2, estado: "vigiente", motivo: null, adoptada_en: "2026-11-17", creado: "2026-11-17T00:00:00Z" },
        { version: 1, estado: "retirada", motivo: "nacimiento", adoptada_en: "2026-11-14", creado: "2026-11-14T00:00:00Z" },
      ],
    };
    const f = servicio((url, init) => {
      if (init?.method === "POST") return json({ ...conPrueba, revertible: false });
      if (url.endsWith("/v1/control")) return json(conPrueba);
      if (url.includes("/v1/agente")) return json(agenteConFilosofia);
      return undefined;
    });
    vi.stubGlobal("fetch", f);
    const v = await pintar(<VistaAgente />);
    await act(async () => { boton("Filosofía").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    await act(async () => { boton("Versión 2").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(textoDe(v)).toContain("Cambio en prueba");
    expect(textoDe(v)).not.toContain("Cambio propuesto");
    expect(textoDe(v)).toMatch(/Hasta el 1 dic/);
    expect(textoDe(v)).toContain("Más paciencia");
    await act(async () => { boton("Volver a la versión anterior").click(); });
    const aceptar = [...document.querySelectorAll("dialog button")].find(b => textoDe(b) === "Volver") as HTMLButtonElement;
    await act(async () => { aceptar.click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const post = f.mock.calls.find(c => c[1]?.method === "POST")!;
    expect(String(post[0])).toBe("https://agente.test/v1/control/filosofia/revertir");
    expect(boton("Volver a la versión anterior").disabled).toBe(true);
  });

  it("usoDelTope se queda entre 0 y 100 y sin tope no hay barra", () => {
    expect(usoDelTope("1.84", "10")).toBeCloseTo(18.4);
    expect(usoDelTope("30", "10")).toBe(100);
    expect(usoDelTope("5", "0")).toBe(0);
  });
});

describe("Alpha: todas las decisiones", () => {
  const RESUMEN = { id: 7, fecha: "2026-11-16", tipo: "operar", sombra: true, veredicto: "aprobada", razonamiento: "r",
    creado: "2026-11-16T23:46:30Z", operaciones: [{ ticker: "RDDT", lado: "compra" }, { ticker: "MSFT", lado: "compra" }] };

  it("las agrupa por día con su título y busca al dejar de escribir", async () => {
    const f = vi.fn().mockImplementation(async (url: string) => json(url.includes("/v1/diario") ? { items: [] } : { items: [RESUMEN], siguiente: null }));
    vi.stubGlobal("fetch", f);
    try {
      const v = await pintar(<Decisiones />);
      expect(String(f.mock.calls[0][0])).toBe("https://agente.test/v1/decisiones?limite=100");
      expect(textoDe(v)).toContain("noviembre de 2026");
      expect(textoDe(v)).toContain("16 nov");
      expect(textoDe(v)).toContain("Compra RDDT y MSFT");
      expect(textoDe(v)).toContain("Aprobada");
      expect(v.querySelector("a.pa-fila")?.getAttribute("href")).toBe("/admin/alpha/decisiones/7?desde=decisiones");
      vi.useFakeTimers();
      const campo = v.querySelector("input")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "crudo");
        campo.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(400); });
      expect(f.mock.calls.some(c => String(c[0]) === "https://agente.test/v1/diario?q=crudo")).toBe(true);
      expect(textoDe(v)).toContain("Nada con «crudo»");
    } finally { vi.useRealTimers(); }
  });

  it("enseña la revisión sin decisión arriba y conserva las decisiones", async () => {
    const revision = { fecha: "2026-12-28", tipo: "sin_novedad", decision_id: null, informe_id: 12, titulo: "Cierre del 2026-12-28: sin novedad" };
    const f = vi.fn().mockImplementation(async (url: string) => json(
      url.includes("/v1/diario") ? { items: [] } : { items: [RESUMEN], siguiente: null, ultima_revision: revision }));
    vi.stubGlobal("fetch", f);
    const v = await pintar(<Decisiones />);
    const t = textoDe(v);
    expect(t).toContain("Revisión del cierre");
    expect(t).toContain("Sin novedad");
    expect(v.querySelector('a[href="/admin/alpha/informes/12"]')).toBeTruthy();
    expect(v.querySelector('a[href="/admin/alpha/decisiones/7?desde=decisiones"]')).toBeTruthy();
  });

  it("el título junta las empresas por lado y sin operaciones usa el tipo", () => {
    const t = ((k: string) => ({ pnl_agente_lado_compra: "Compra", pnl_agente_lado_venta: "Venta", pnl_agente_dec_tipo_nada: "Sin operar" }[k] ?? k)) as never;
    expect(tituloDecision([{ ticker: "A", lado: "compra" }, { ticker: "B", lado: "venta" }, { ticker: "C", lado: "compra" }], "operar", t, "es"))
      .toBe("Compra A y C y Venta B");
    expect(tituloDecision([], "nada", t, "es")).toBe("Sin operar");
  });
});

describe("Alpha: el día", () => {
  it("cada tarea sale con lo que hizo, lo que falló y lo pendiente a su hora", async () => {
    const dia = {
      fecha: "2026-11-16", ordenes_ejecutadas: 0,
      programa: [{ tarea: "vigia_previo", hora: "2026-11-16T13:45:00Z" }, { tarea: "ejecucion", hora: "2026-11-16T14:35:00Z" },
        { tarea: "despertar", hora: "2026-11-16T22:30:00Z" }, { tarea: "consolidacion", hora: "2099-11-17T00:30:00Z" }],
      ejecuciones: [
        { id: 1, tarea: "vigia_previo", fecha_ny: "2026-11-16", estado: "hecha", empezada: "2026-11-16T13:45:00Z", terminada: "2026-11-16T13:46:00Z", error: null },
        { id: 2, tarea: "ejecucion", fecha_ny: "2026-11-16", estado: "fallida", empezada: "2026-11-16T14:35:00Z", terminada: "2026-11-16T14:36:00Z", error: "sin precio; detalle" },
        { id: 3, tarea: "despertar", fecha_ny: "2026-11-16", estado: "hecha", empezada: "2026-11-16T22:30:00Z", terminada: "2026-11-16T22:47:00Z", error: null }],
      eventos: [
        { id: 9, ocurrido: "2026-11-16T13:46:00Z", origen: "sistema", tipo: "premarket", ticker: null, datos: { empresas: 30, con_precio: 22, movimientos: 2 }, ejecucion_id: 1 },
        { id: 10, ocurrido: "2026-11-16T22:47:00Z", origen: "ciclo", tipo: "decision", ticker: null, datos: { decision_id: 3 }, ejecucion_id: 3 }],
      decisiones: [{ id: 3, fecha: "2026-11-16", tipo: "operar", sombra: true, veredicto: "aprobada", razonamiento: "", creado: "2026-11-16T22:40:00Z", operaciones: [{ ticker: "RDDT", lado: "compra" }] }],
    };
    const v = await pintar(<TareasDelDia dia={dia as never} />);
    const t = textoDe(v);
    expect(t).toContain("2 movimientos fuertes en el premarket");
    expect(t).toContain("sin precio");
    expect(t).not.toContain("detalle");
    expect(t).toContain("Compra RDDT · Aprobada");
    expect(t).toContain("Ordena lo aprendido");
    // Cada hora sale en Nueva York y en Madrid (en noviembre, 6 horas de diferencia).
    expect(t).toContain("08:46 NY");
    expect(t).toContain("14:46 Madrid");
    expect(t).toContain("17:47 NY");
    expect(t).toContain("23:47 Madrid");
    expect(v.querySelectorAll("li.hecho")).toHaveLength(2);
    expect(v.querySelectorAll("li.fallo")).toHaveLength(1);
    expect(v.querySelectorAll("li.pendiente")).toHaveLength(1);
  });
});

describe("Alpha: En vivo", () => {
  const T = new Proxy({}, { get: (_, k: string) => (k === "pipe" ? { limites: ["", ""], revisor: ["", ""], ordenes: ["", ""], diario: ["", ""] }
    : k === "lista" ? (xs: string[]) => xs.join(", ") : (...a: unknown[]) => `${k}${a.length ? `(${a.join(",")})` : ""}`) }) as unknown as Textos;
  const llamada = (id: number, creado: string, latencia: number, extra: object) => ({ id, etapa: "agente", paso: id, modelo: "deepseek-flash", enviado: [],
    respuesta: "", razonamiento: "Mira la cartera.", herramientas_pedidas: [], coste_usd: "0.001", latencia_ms: latencia, ok: true, error: null, creado, ...extra });

  // Mensajes con la forma exacta de usuario_ciclo y usuario_exploracion (prompts.py).
  const MENSAJE_DIA = [
    "Date (New York): 2026-11-16", "",
    "## Why you were woken today", '"daily close"', "",
    "## Your scheduled wake-ups", "none", 'Limits: {"max": 3}', "",
    "## Your written philosophy", "Filosofía guardada.", "",
    "## Your approved lessons", '[{"id": 1, "lesson": "una"}, {"id": 2, "lesson": "dos"}]', "",
    "## Realized performance, closed trades and coverage", '{"x": 1}', "",
    "## Your research cards index", '[{"ticker": "AAA", "version": 1, "certainty": "confirmada", "updated": "2026-11-01", "in_portfolio": true}, {"ticker": "BBB", "version": 1, "certainty": "conjetura", "updated": null, "in_portfolio": false}]', "",
    "## Your recent decisions (with realized outcomes)", "none yet", "",
    "## Your measurable theses, graded by code (recently resolved and hit record)", "none yet", "",
    "## Your open questions (agenda, by priority; 1 is highest)", "none open", "",
    "## Portfolio (computed by code)", '{"cash": 100, "total_value": 5100, "drawdown_from_high": 0, "mode": "normal", "positions": [{"ticker": "SAVED", "shares": 1, "avg_cost": 10, "price": 11, "weight": 0.01, "return": 0.1}], "limits": {}}', "",
    "## Alerts raised today by the watcher", "none", "",
    "## Your follow-up tiers", '{"follow_up_tiers": {"posiciones": ["SAVED"], "con_ficha": ["CCC"], "con_niveles": ["DDD"], "resto": 1, "total": 4}}', "",
  ].join("\n");
  const MENSAJE_EXPLORACION = [
    "Date (New York): 2026-11-20", "",
    "## Your assigned sectors this session", '["Technology", "Energy"]', "",
    "## Previous exploration sessions", "3", "",
    "## Your written philosophy", "Filosofía guardada.", "",
    "## Your approved lessons", "none yet", "",
    "## Realized performance, closed trades and coverage", "not recorded", "",
    "## Your research cards index", '[{"ticker": "EEE", "version": 1, "certainty": "conjetura", "updated": "2026-11-20", "in_portfolio": false}]', "",
    "## Your measurable theses, graded by code", "none yet", "",
    "## Your open questions (agenda, by priority; 1 is highest)", "none open", "",
  ].join("\n");
  const conMensaje = (texto: string, extra: object = {}) => [llamada(1, "2026-11-16T23:46:40Z", 2000,
    { enviado: [{ role: "system", content: "sys" }, { role: "user", content: texto }], ...extra })];

  it("el replay marca la cartera guardada en su primer mensaje, no la de hoy", () => {
    const ll = conMensaje(MENSAJE_DIA, { razonamiento: "SAVED y TODAY hoy." });
    const ctx = contextoSesion(ll as never);
    expect(ctx).toMatchObject({ lecciones: 2, fichas: 2, seguimiento: 4, cartera: ["SAVED"] });
    expect(ctx.universo).toEqual(expect.arrayContaining(["AAA", "BBB", "CCC", "DDD", "SAVED"]));
    const r = sesionDe(ll as never, null, T);
    expect(r.cartera?.has("SAVED")).toBe(true);
    expect(r.cartera?.has("TODAY")).toBe(false);
    expect(r.emp).toContain("SAVED");
    expect(r.emp).not.toContain("TODAY");
    const despierta = r.P[0];
    expect(despierta.tipo === "despierta" && despierta.texto).toContain("ctxLecciones(2)");
    expect(despierta.tipo === "despierta" && despierta.texto).toContain("ctxFichas(2)");
    expect(despierta.tipo === "despierta" && despierta.texto).not.toContain("ctxFilosofia");
  });

  it("la exploración cuenta de su mensaje guardado y no tiene bloque de cartera", () => {
    const ll = conMensaje(MENSAJE_EXPLORACION);
    expect(contextoSesion(ll as never)).toMatchObject({ lecciones: 0, fichas: 1, seguimiento: null, cartera: null });
    expect(contextoSesion(ll as never).universo).toEqual(["EEE"]);
    expect(sesionDe(ll as never, null, T).cartera).toBeNull();
  });

  // La agenda que el modelo recibió: las abiertas de listar(), por prioridad y luego id.
  const AGENDA_JSON = '[{"id": 11, "ticker": "AAA", "pregunta": "¿Sube AAA con la cartera guardada?", "prioridad": 1, "motivo": "motivo uno", "criterio_cierre": "cierre uno", "estado": "abierta", "respuesta": null, "motivo_descarte": null, "creado": "2026-11-10T00:00:00+00:00", "cerrada_en": null}, {"id": 12, "ticker": null, "pregunta": "¿La segunda pregunta guardada?", "prioridad": 3, "motivo": "motivo dos", "criterio_cierre": "cierre dos", "estado": "abierta", "respuesta": null, "motivo_descarte": null, "creado": "2026-11-11T00:00:00+00:00", "cerrada_en": null}]';

  it("la pregunta de la causa sale del primer mensaje guardado, la de mayor prioridad", () => {
    const dia = conMensaje(MENSAJE_DIA.replace("none open", AGENDA_JSON));
    expect(contextoSesion(dia as never).pregunta).toBe("¿Sube AAA con la cartera guardada?");
    expect(sesionDe(dia as never, null, T).pregunta).toBe("¿Sube AAA con la cartera guardada?");
    // Aunque la lista viniera desordenada, manda la prioridad (1 es la mayor), no la posición.
    const girada = [...JSON.parse(AGENDA_JSON)].reverse();
    const desorden = conMensaje(MENSAJE_DIA.replace("none open", JSON.stringify(girada)));
    expect(contextoSesion(desorden as never).pregunta).toBe("¿Sube AAA con la cartera guardada?");
    expect(sesionDe(desorden as never, null, T).pregunta).toBe("¿Sube AAA con la cartera guardada?");
    const exp = conMensaje(MENSAJE_EXPLORACION.replace("none open", AGENDA_JSON));
    expect(contextoSesion(exp as never).pregunta).toBe("¿Sube AAA con la cartera guardada?");
    expect(sesionDe(exp as never, null, T).pregunta).toBe("¿Sube AAA con la cartera guardada?");
  });

  it("sin bloque de agenda legible en el mensaje guardado no hay pregunta", () => {
    expect(contextoSesion(conMensaje(MENSAJE_DIA) as never).pregunta).toBeNull();
    expect(sesionDe(conMensaje(MENSAJE_DIA) as never, null, T).pregunta).toBeNull();
    const roto = conMensaje(MENSAJE_DIA.replace("none open", "[{roto"));
    expect(contextoSesion(roto as never).pregunta).toBeNull();
    expect(sesionDe(roto as never, null, T).pregunta).toBeNull();
    const sinBloque = MENSAJE_DIA.split("\n").filter(l => !l.includes("open questions") && l !== "none open").join("\n");
    expect(contextoSesion(conMensaje(sinBloque) as never).pregunta).toBeNull();
    expect(sesionDe(conMensaje(sinBloque) as never, null, T).pregunta).toBeNull();
  });

  it("con el contexto guardado ilegible no hay marcas ni conteos", () => {
    const roto = MENSAJE_DIA.replace('[{"id": 1, "lesson": "una"}, {"id": 2, "lesson": "dos"}]', "[{roto")
      .replace(/\[\{"ticker": "AAA".*\}\]/, "{roto")
      .replace(/\{"cash": 100.*\}/, "{roto")
      .replace(/\{"follow_up_tiers".*\}\}/, "{roto");
    const ll = conMensaje(roto);
    expect(contextoSesion(ll as never)).toEqual({ filosofia: null, lecciones: null, fichas: null, seguimiento: null, cartera: null, universo: [], pregunta: null });
    const r = sesionDe(ll as never, null, T);
    expect(r.cartera).toBeNull();
    const despierta = r.P[0];
    expect(despierta.tipo === "despierta" && despierta.texto).toBe("");
    const sin = sesionDe([llamada(1, "2026-11-16T23:46:40Z", 2000, {})] as never, null, T);
    expect(sin.cartera).toBeNull();
  });

  it("las herramientas de una vuelta salen juntas y duran el hueco real hasta la siguiente llamada", () => {
    const ll = [
      llamada(1, "2026-11-16T23:46:40Z", 2000, { herramientas_pedidas: [{ id: "a", function: { name: "price", arguments: "{\"tickers\":[\"AAA\",\"BBB\"]}" } },
        { id: "b", function: { name: "portfolio", arguments: "{}" } }] }),
      llamada(2, "2026-11-16T23:46:50Z", 4000, { enviado: [{ role: "tool", tool_call_id: "b", content: "{\"cash\": 5000}" }] }),
    ];
    const r = sesionDe(ll as never, null, T);
    const pide = r.P.find(e => e.tipo === "pide")!;
    expect(pide.tipo === "pide" && pide.hs.map(h => [h.h, h.tks])).toEqual([["price", ["AAA", "BBB"]], ["portfolio", []]]);
    // De que acaba la llamada 1 (40 s) a que empieza la 2 (50 − 4 = 46 s): 6 s reales.
    expect(pide.tipo === "pide" && pide.real).toBe(6);
    expect(r.P.map(e => e.tipo)).toEqual(["despierta", "piensa", "pide", "piensa"]);
  });

  it("un ciclo en curso acaba en la vuelta abierta que está pensando", () => {
    const r = sesionDe([llamada(1, "2026-11-16T23:46:40Z", 2000, {})] as never, null, T, true);
    const ultimo = r.P.at(-1)!;
    expect(ultimo.tipo === "piensa" && ultimo.abierta).toBe(true);
  });

  it("sin tokens guardados no hay puntos del núcleo; con tokens, cada 50 es un punto", () => {
    const sin = sesionDe([llamada(1, "2026-11-16T23:46:40Z", 2000, {})] as never, null, T);
    expect(sin.G).toHaveLength(0);
    const con = sesionDe([llamada(1, "2026-11-16T23:46:40Z", 2000, { prompt_tokens: 1000, completion_tokens: 250 })] as never, null, T);
    expect(con.G.length).toBe(25);
    expect(con.tokens).toBe(true);
  });
});

describe("Alpha: cómo llegó aquí", () => {
  const vuelta = (paso: number, extra: object) => ({
    id: paso, etapa: "agente", paso, modelo: "m", enviado: [], respuesta: "", razonamiento: null, herramientas_pedidas: [],
    coste_usd: "0.0015", latencia_ms: 1200, ok: true, error: null, creado: "2026-11-17T23:46:39Z", ...extra,
  });
  const LLAMADAS = [
    vuelta(1, {
      enviado: [{ role: "system", content: "Eres el agente" }, { role: "user", content: "Contexto de hoy" }],
      razonamiento: "Let me screen the watchlist first.",
      herramientas_pedidas: [{ id: "c1", function: { name: "screen", arguments: "{\"sort\": \"drawdown\"}" } },
        { id: "c2", function: { name: "valuation", arguments: "{\"ticker\": \"TSM\"}" } }],
    }),
    vuelta(2, {
      enviado: [
        { role: "tool", tool_call_id: "c1", content: JSON.stringify({ universe: 2, shown: 2, sort: "drawdown", columns: "ticker close", rows: ["AAA 10.5 -3.2 41 -12.3", "BBB 20 1 55 -2"] }) },
        { role: "tool", tool_call_id: "c2", content: JSON.stringify({ error: "sin datos" }) },
        { role: "user", content: "Last turn: no more tools are available." }],
      respuesta: JSON.stringify({ decision: { tipo: "operar", operaciones: [{ lado: "compra", ticker: "RDDT" }] } }),
    }),
    { ...vuelta(3, { respuesta: JSON.stringify({ verdict: "approve", reason: "Encaja" }) }), id: 3, etapa: "revisor", paso: 1 },
  ];
  const conLlamadas = (items: unknown[]) => vi.fn((url: string) => Promise.resolve(json(
    url.endsWith("/llamadas") ? { items } : {
      id: 3, ejecucion_id: 5, fecha_ny: "2026-11-17", tipo: "operar", sombra: true, playbook_version_id: 1,
      propuesta: { operaciones: [] }, razonamiento: "Compro RDDT", previsiones: [], revisor_veredicto: "aprobada",
      revisor_motivo: null, modelo: "deepseek", creado: "2026-11-17T23:46:30Z", ordenes: [],
    })));

  it("lista cada vuelta y empuja el resultado de una herramienta dentro de la misma hoja", async () => {
    vi.stubGlobal("fetch", conLlamadas(LLAMADAS));
    const { default: Decision } = await import("./Decision");
    const v = await pintar(<Decision id="3" />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("Cómo llegó aquí");
    // Las herramientas van con su nombre real, nunca traducidas.
    expect(t).toContain("screen y valuation");
    expect(t).toContain("Decisión final");
    expect(t).toContain("Operar · compra RDDT");
    expect(t).toContain("2 vueltas del agente y el revisor");
    expect(t).toContain("Verlo en vivo");
    await act(async () => { boton("screen y valuation").click(); });
    const hoja = document.querySelector("dialog.hoja-liga[open]")!;
    expect(textoDe(hoja)).toContain("Vuelta 1");
    expect(textoDe(hoja)).toContain("Lo que tenía al despertar");
    expect(textoDe(hoja)).toContain("Let me screen the watchlist first.");
    expect(textoDe(hoja)).toContain("sin datos");
    const enHoja = (texto: string) => [...hoja.querySelectorAll("button")].find(b => textoDe(b).startsWith(texto))!;
    expect(textoDe(hoja)).toContain("valuation · TSM");
    await act(async () => { enHoja("screen").click(); });
    expect(textoDe(hoja.querySelector("h2")!)).toBe("screen");
    expect(textoDe(hoja)).toContain("AAA");
    expect(textoDe(hoja)).toContain("−12,3 %");
    await act(async () => { hoja.querySelector<HTMLButtonElement>(".hoja-liga-acc.atras")!.click(); });
    expect(textoDe(hoja.querySelector("h2")!)).toBe("Vuelta 1");
  });

  it("una decisión anterior al registro lo dice en vez de quedarse en blanco", async () => {
    vi.stubGlobal("fetch", conLlamadas([]));
    const { default: Decision } = await import("./Decision");
    const v = await pintar(<Decision id="2" />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(textoDe(v)).toContain("Sin registro de pasos");
  });
});

describe("Alpha: chat, informes y despertares", () => {
  const CONV = { id: 5, titulo: "", creado: "2026-11-16T10:00:00Z", actualizado_en: "2026-11-16T10:05:00Z", n_mensajes: 2 };
  const HILO = { ...CONV, mensajes: [
    { id: 1, papel: "dueno", contenido: "¿Por qué no compraste ayer?", creado: "2026-11-16T10:00:00Z" },
    { id: 2, papel: "agente", contenido: "No llegaba al margen que me exijo.", creado: "2026-11-16T10:00:30Z" }] };
  const servicioChat = (estadoEnvio = 200) => vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && String(url).endsWith("/mensajes")) {
      return estadoEnvio === 200
        ? json({ id: 3, papel: "agente", contenido: "Sigo esperando un precio mejor.", creado: "2026-11-16T10:06:00Z" })
        : json({}, estadoEnvio);
    }
    if (String(url).endsWith("/v1/chat/5")) return json(HILO);
    if (String(url).endsWith("/v1/chat")) return json({ items: [CONV] });
    return rutasHoy(url);
  });

  const escribirYEnviar = async (v: Element, texto: string) => {
    const campo = v.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(campo, texto);
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = v.querySelector("form.pa-compositor")!;
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  };

  it("abrir Preguntar no envía nada; al enviar manda una vez y enseña la respuesta", async () => {
    const f = servicioChat();
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { boton("Preguntar").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(textoDe(v)).toContain("No llegaba al margen que me exijo.");
    expect(f.mock.calls.some(c => c[1]?.method === "POST")).toBe(false);
    await escribirYEnviar(v as never, "¿Y hoy?");
    expect(textoDe(v)).toContain("¿Y hoy?");
    expect(textoDe(v)).toContain("Sigo esperando un precio mejor.");
    const post = f.mock.calls.find(c => c[1]?.method === "POST")!;
    expect(String(post[0])).toBe("https://agente.test/v1/chat/5/mensajes");
    expect(JSON.parse(post[1].body)).toEqual({ texto: "¿Y hoy?" });
    expect(f.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(1);
  });

  it("con el tope de IA alcanzado (429) no reintenta y devuelve el texto al campo", async () => {
    const f = servicioChat(429);
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { boton("Preguntar").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    await escribirYEnviar(v as never, "¿Y hoy?");
    expect(textoDe(v)).toContain("El presupuesto de IA de hoy está agotado");
    expect(v.querySelector("textarea")).toHaveProperty("value", "¿Y hoy?");
    expect(f.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(1);
  });

  it("un doble envío seguido manda una sola vez, conserva el mensaje y libera el candado", async () => {
    const f = servicioChat();
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { boton("Preguntar").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const campo = v.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(campo, "¿Y hoy?");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = v.querySelector("form.pa-compositor")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(f.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(1);
    expect(textoDe(v)).toContain("¿Y hoy?");
    expect(textoDe(v)).toContain("Sigo esperando un precio mejor.");
    await escribirYEnviar(v as never, "¿Y mañana?");
    expect(f.mock.calls.filter(c => c[1]?.method === "POST")).toHaveLength(2);
    expect(textoDe(v)).toContain("¿Y mañana?");
  });

  it("Ahora enseña el último informe en primera persona", async () => {
    const resumen = { id: 9, tipo: "decision", fecha_ny: "2026-11-16", decision_id: 3, estado: "publicado", titulo: "Hoy no he operado", modelo: "m", creado: "2026-11-16T23:00:00Z" };
    const f = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).endsWith("/v1/informes/9")) return json({ ...resumen, cuerpo: "No he comprado nada hoy.\n\nSegundo párrafo.", cifras: {} });
      if (String(url).includes("/v1/informes")) return json({ items: [resumen] });
      return rutasHoy(url);
    });
    vi.stubGlobal("fetch", f);
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("Último informe");
    expect(t).toContain("Hoy no he operado");
    expect(t).toContain("No he comprado nada hoy.");
  });

  it("el informe de código no enseña decisión ni modelo", async () => {
    const f = vi.fn().mockImplementation(async () => json({
      id: 15, tipo: "parte_diario", fecha_ny: "2026-12-28", decision_id: null, estado: "publicado",
      titulo: "Cierre del 2026-12-28: sin novedad", modelo: null, creado: "2026-12-28T23:00:00Z",
      cuerpo: "Revisé el cierre del 2026-12-28. No hubo motivo para actuar.", cifras: { revision: "sin_novedad" },
    }));
    vi.stubGlobal("fetch", f);
    const { default: PaginaInforme } = await import("./Informe");
    const v = await pintar(<PaginaInforme id="15" />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("Escrito por el código");
    expect(t).not.toContain("Ver la decisión");
    expect(t).not.toContain("La decisión");
  });

  it("el detalle del informe pinta el cuerpo como texto, sin HTML ni pasos", async () => {
    const f = vi.fn().mockImplementation(async () => json({
      id: 9, tipo: "decision", fecha_ny: "2026-11-16", decision_id: 3, estado: "borrador", titulo: "Hoy he vendido",
      modelo: "m", creado: "2026-11-16T23:00:00Z", cuerpo: "He vendido <b>todo</b> hoy.\n\nY espero **mejores precios**.", cifras: {},
    }));
    vi.stubGlobal("fetch", f);
    const v = await pintar(<DetalleInforme id={9} />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("He vendido <b>todo</b> hoy.");
    expect(t).toContain("**mejores precios**");
    expect(v.querySelector("strong")).toBeNull();
    expect(t).not.toContain("Borrador");
    expect(t).toContain("La decisión");
  });

  const diaConDespertar = (eventos: unknown[]) => ({
    fecha: "2026-11-16", ordenes_ejecutadas: 0,
    programa: [{ tarea: "despertar", hora: "2026-11-16T22:30:00Z" }],
    ejecuciones: [{ id: 5, tarea: "despertar", fecha_ny: "2026-11-16", estado: "hecha", empezada: "2026-11-16T22:30:00Z", terminada: "2026-11-16T22:47:00Z", error: null }],
    eventos, decisiones: [],
  });

  it("el cierre dice por qué se despertó, con empresa y presentación ante la SEC", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const dia = diaConDespertar([
      { id: 20, ocurrido: "2026-11-16T22:47:00Z", origen: "vigia", tipo: "ciclo_pendiente", ticker: null, ejecucion_id: 5,
        datos: { despertar: true, motivos: ["nivel_cruzado", "presentacion_sec"], nivel_cruzado: [{ ticker: "HLNE" }],
          movimiento_fuerte: [], resultados: [], presentaciones_sec: [{ ticker: "NVDA", formulario: "8-K", fecha: "2026-11-16", url: "https://www.sec.gov/edgar/1" }] } },
    ]);
    const v = await pintar(<TareasDelDia dia={dia as never} />);
    const t = textoDe(v);
    expect(t).toContain("Un precio cruzó un nivel fijado: HLNE");
    expect(t).toContain("NVDA · 8-K");
  });

  it("sin novedad dice que no se despertó y cuándo fue su última sesión", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const dia = diaConDespertar([
      { id: 20, ocurrido: "2026-11-16T22:47:00Z", origen: "vigia", tipo: "sin_novedad", ticker: null, ejecucion_id: 5,
        datos: { ultima_sesion: "2026-11-13", dias_desde_ultima_sesion: 3 } },
    ]);
    const v = await pintar(<TareasDelDia dia={dia as never} />);
    const t = textoDe(v);
    expect(t).toContain("no hubo motivo para despertarlo");
    expect(t).toContain("hace 3 días");
  });
});

describe("Alpha: revisión previa al despliegue", () => {
  it("urlSegura solo acepta http y https; las presentaciones de la SEC sin URL segura quedan en texto", () => {
    expect(urlSegura("https://www.sec.gov/edgar/1")).toBe("https://www.sec.gov/edgar/1");
    expect(urlSegura("http://example.com/x")).toBe("http://example.com/x");
    expect(urlSegura("  https://example.com/x  ")).toBe("https://example.com/x");
    expect(urlSegura("javascript:alert(1)")).toBeNull();
    expect(urlSegura("data:text/html,<b>x</b>")).toBeNull();
    expect(urlSegura("//evil.example/x")).toBeNull();
    expect(urlSegura("")).toBeNull();
    expect(urlSegura(null)).toBeNull();
    expect(urlSegura(undefined)).toBeNull();
    const secs = presentacionesDe({ presentaciones_sec: [
      { ticker: "NVDA", formulario: "8-K", fecha: "2026-11-16", url: "javascript:alert(1)" },
      { ticker: "MSFT", formulario: "10-K", fecha: "2026-11-16", url: "https://www.sec.gov/edgar/2" },
    ] });
    expect(secs[0].url).toBeNull();
    expect(secs[1].url).toBe("https://www.sec.gov/edgar/2");
  });

  it("Fuentes enlaza solo URL http o https y el resto queda en texto", async () => {
    const items = [
      { id: 1, url: "javascript:alert(1)", titulo: "Fuente mala", tipo: "web", ticker: "AAA", leida: "2026-11-16T10:00:00Z", extracto: "x", decision_id: null },
      { id: 2, url: "https://example.com/buena", titulo: "Fuente buena", tipo: "web", ticker: "AAA", leida: "2026-11-16T10:00:00Z", extracto: "y", decision_id: null },
      { id: 3, url: "//evil.example/x", titulo: "Fuente relativa", tipo: "sec", ticker: "AAA", leida: "2026-11-16T10:00:00Z", extracto: "z", decision_id: null },
    ];
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => json({ items })));
    const v = await pintar(<Fuentes />);
    const hrefs = [...v.querySelectorAll("a")].map(a => a.getAttribute("href"));
    expect(hrefs).toEqual(["https://example.com/buena"]);
    expect(textoDe(v)).toContain("Fuente mala");
    expect(textoDe(v)).toContain("Fuente relativa");
  });

  it("la filosofía se enseña entera: introducción, secciones y prosa", async () => {
    const contenido = "Introducción que no debe perderse.\n\n## Primera sección\nProsa de la primera sección.\n- Una regla visible\n\n## Segunda sección\nOtra prosa final.";
    const agente = { ...AGENTE_VACIO, filosofia: { version: 3, contenido }, versiones: [] };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => json(
      String(url).endsWith("/v1/control") ? CONTROL : String(url).includes("/v1/agente") ? agente : AGENTE_VACIO)));
    const v = await pintar(<VistaAgente />);
    await act(async () => { boton("Filosofía").click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("Introducción que no debe perderse.");
    expect(t).toContain("Primera sección");
    expect(t).toContain("Prosa de la primera sección.");
    expect(t).toContain("Una regla visible");
    expect(t).toContain("Segunda sección");
    expect(t).toContain("Otra prosa final.");
  });

  it("el margen operativo negativo conserva el signo en Seguimiento", async () => {
    const seg = { fecha_precios: "2026-11-16", columnas: "ticker last_close next_earnings drawdown_from_1y_high% change_1m% forward_pe operating_margin% revenue_growth% rsi14",
      filas: ["AAA 100 2026-12-01 -5 1 10 -12.5 2 50"], sin_precios: [], fecha_fundamentales: null, lista: [] };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => json(
      String(url).includes("/v1/seguimiento") ? seg : String(url).includes("/v1/agente") ? AGENTE_VACIO : HOY_VACIO)));
    const v = await pintar(<Seguimiento />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const margen = [...v.querySelectorAll("button")].find(b => textoDe(b).trim() === "Margen")!;
    await act(async () => { margen.click(); });
    expect(textoDe(v)).toContain("−12,5");
    expect(textoDe(v)).not.toContain("+12,5");
  });

  it("subDecision marca las decisiones en sombra", () => {
    const t = ((k: string) => ({ pnl_agente_ver_aprobada: "Aprobada", pnl_agente_dec_en_sombra: "En sombra" }[k] ?? k)) as never;
    expect(subDecision({ veredicto: "aprobada", sombra: true }, t, "16 nov")).toBe("16 nov · Aprobada · En sombra");
    expect(subDecision({ veredicto: "aprobada", sombra: false }, t, "16 nov")).toBe("16 nov · Aprobada");
  });

  it("fechaMaximoConocida no adivina la fecha en una serie truncada", () => {
    const serie = (vals: [string, string][]) => vals.map(([fecha, valor_maximo]) => ({ fecha, valor_total: valor_maximo, valor_maximo }));
    expect(fechaMaximoConocida(serie([["2026-01-01", "1000"], ["2026-02-01", "1000"]]), "1000")).toBeNull();
    expect(fechaMaximoConocida(serie([["2026-01-01", "900"], ["2026-02-01", "1000"], ["2026-03-01", "1000"]]), "1000")).toBe("2026-02-01");
    expect(fechaMaximoConocida(serie([["2026-01-01", "1000"]]), "1000")).toBeNull();
    expect(fechaMaximoConocida(serie([["2026-01-01", "900"]]), "1000")).toBeNull();
    expect(fechaMaximoConocida([], "1000")).toBeNull();
  });

  it("en pausa manda el motivo sobre el próximo despertar; la caída va sin signo y sin fecha inventada", async () => {
    const hoyPausa = {
      estado: { parada: false, parada_motivo: null, modo: "pausa", ia_activa: true, sombra: false },
      cartera: { caja: "500", valor_total: "950", valor_maximo: "1000", caida_desde_maximo: "-0.05",
        posiciones: [{ ticker: "AAA", acciones: "1", coste_medio: "10", precio: "450", valor: "450", rentabilidad: "0.1", peso: "0.47" }] },
      serie: [{ fecha: "2026-01-01", valor_total: "900", valor_maximo: "1000" }, { fecha: "2026-02-01", valor_total: "950", valor_maximo: "1000" }],
      ultima_decision: null, decisiones_total: 0, dia: "2026-11-15", dia_anterior: null, eventos: [],
      despertares: [{ fecha: "2999-01-01", tarea: "despertar", hora: "2999-01-01T15:30:00Z" }],
    };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => json(
      String(url).includes("/v1/hoy") ? hoyPausa : String(url).includes("/v1/informes") ? { items: [] } : String(url).includes("/v1/ciclo/") ? SIN_CICLO : String(url).includes("/v1/dia/") ? DIA_VACIO : HOY_VACIO)));
    const v = await pintar(<AgenteRaiz />);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const t = textoDe(v);
    expect(t).toContain("En pausa");
    expect(t).toContain("La cartera ha caído hasta el límite de pausa. Decide Manuel.");
    expect(t).not.toContain("se despierta si hay novedad");
    expect(t).not.toContain("+5,0");
    const pie = [...v.querySelectorAll("p")].find(p => textoDe(p).includes("de su máximo"));
    expect(pie).toBeTruthy();
    expect(textoDe(pie!).replace(/\u00a0/g, " ")).toContain("A un 5,0 % de su máximo (1.000,00 $)");
    expect(textoDe(pie!)).not.toContain("1 ene");
  });
});
