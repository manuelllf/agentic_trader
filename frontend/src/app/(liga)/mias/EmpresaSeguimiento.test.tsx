// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leerPila, reiniciarCapasParaTest } from "@/lib/liga/capas";
import { invalidar } from "@/lib/liga/cache";
import {
  ContenidoEmpresa,
  VistaEmpresaLista,
  VistaPosicionEmpresa,
  type PaginaPosicion,
} from "./EmpresaSeguimiento";
import type { EmpresaFichaSeguimiento, Posicion } from "./seguimientoApi";
import { precioActual } from "./seguimientoModelo";

const llamarMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/liga/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/liga/api")>("@/lib/liga/api");
  return { ...real, llamar: llamarMock };
});

const idiomaPrueba = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl")>();
  const [commonEs, seguimientoEs, appLigaEs, pantallasEs, strategiesEs,
    commonEn, seguimientoEn, appLigaEn, pantallasEn, strategiesEn] = await Promise.all([
    import("@vennett/textos/messages/es/common.json"),
    import("@vennett/textos/messages/es/seguimiento.json"),
    import("@vennett/textos/messages/es/appLiga.json"),
    import("@vennett/textos/messages/es/pantallas.json"),
    import("@vennett/textos/messages/es/strategies.json"),
    import("@vennett/textos/messages/en/common.json"),
    import("@vennett/textos/messages/en/seguimiento.json"),
    import("@vennett/textos/messages/en/appLiga.json"),
    import("@vennett/textos/messages/en/pantallas.json"),
    import("@vennett/textos/messages/en/strategies.json"),
  ]);
  const es = {
    ...commonEs.default, ...seguimientoEs.default, ...appLigaEs.default,
    ...pantallasEs.default, ...strategiesEs.default,
  } as Record<string, string>;
  const en = {
    ...commonEn.default, ...seguimientoEn.default, ...appLigaEn.default,
    ...pantallasEn.default, ...strategiesEn.default,
  } as Record<string, string>;
  const t = (key: string, values?: Record<string, string | number>) =>
    ((idiomaPrueba.valor === "en" ? en : es)[key] ?? key)
      .replace(/\{(\w+)\}/g, (_, k: string) => String(values?.[k] ?? `{${k}}`));
  return { ...actual, useTranslations: () => t, useLocale: () => idiomaPrueba.valor };
});

function serieDias(n: number, base = 80, paso = 0.1): { dia: string; cierre: string }[] {
  const out: { dia: string; cierre: string }[] = [];
  const fin = Date.UTC(2026, 11, 24);
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(fin - i * 86_400_000);
    const ymd = d.toISOString().slice(0, 10);
    out.push({ dia: ymd, cierre: (base + (n - i) * paso).toFixed(2) });
  }
  return out;
}

const KO: EmpresaFichaSeguimiento = {
  ticker: "KO",
  nombre: "The Coca-Cola Company",
  corto: "Coca-Cola",
  sector: "Consumo defensivo",
  precio: "95.94",
  precio_dia: "2026-12-24",
  historia: "lista",
  serie: serieDias(500, 67, 0.06),
  rango: { minimo: "67.27", maximo: "100.56", posicion_pct: "86.1" },
  medias: { media_50: "95.65", dif_50_pct: "0.3", media_200: "81.80", dif_200_pct: "17.3" },
  notas: { negocio: 58, precio: 23, deuda: 84, pronto: 47, dia: "2026-12-24" },
  fundamentales_dia: "2026-12-24",
  metricas: {
    per: { valor: "28.4", sector: "21.8" },
    per_previsto: { valor: "27.1", sector: "19.6" },
    valor_contable: { valor: "11.0", sector: "4.2" },
    margen_neto: { valor: "28.7", sector: "11.4" },
    roe: { valor: "40.6", sector: "21.5" },
    crecimiento_ventas: { valor: "7.4", sector: "4.1" },
    deuda_capital: { valor: "107", sector: "84" },
    liquidez: { valor: "1.38", sector: "1.24" },
    dividendo: { valor: "2.2", sector: "2.8" },
    reparto: { valor: "62", sector: "54" },
    beta: { valor: "0.27", sector: null },
    capitalizacion: { valor: "412900000000", sector: null },
    margen_bruto: { valor: "61.1", sector: null },
    margen_operativo: { valor: "29.8", sector: null },
    crecimiento_beneficios: { valor: "8.9", sector: null },
    caja_libre: { valor: "9840000000", sector: null },
    peg: { valor: "3.19", sector: null },
    ev_ebitda: { valor: "23.4", sector: null },
    beneficio_accion: { valor: "3.38", sector: null },
  },
};

const RIVN: EmpresaFichaSeguimiento = {
  ticker: "RIVN",
  nombre: "Rivian Automotive",
  corto: "Rivian",
  sector: "Automoción eléctrica",
  precio: "11.82",
  precio_dia: "2026-12-24",
  historia: "lista",
  serie: serieDias(120, 10, 0.02),
  rango: { minimo: "9.52", maximo: "17.45", posicion_pct: "29.0" },
  medias: { media_50: "11.29", dif_50_pct: "4.7", media_200: null, dif_200_pct: null },
  notas: null,
  fundamentales_dia: "2026-12-24",
  metricas: {
    per: { valor: "12.0", sector: "18.0" },
    per_previsto: { valor: "10.0", sector: "15.0" },
    valor_contable: { valor: "1.8", sector: "2.3" },
    margen_neto: { valor: "-46.2", sector: "6.8" },
    roe: null,
    crecimiento_ventas: { valor: "11.8", sector: "8.5" },
    deuda_capital: { valor: "82", sector: "68" },
    liquidez: { valor: "3.12", sector: "1.45" },
    dividendo: { valor: "0", sector: "2.1" },
    reparto: null,
    beta: { valor: "1.84", sector: null },
    peg: { valor: "1.2", sector: null },
    beneficio_accion: { valor: "-3.21", sector: null },
  },
};

let caja: HTMLDivElement;
let root: Root;

const serieDiaFake = (precio: string, previo = "90") => ({
  d: ["2026-12-24", "2026-12-24"],
  t: ["09:30", "16:00"],
  p: [previo, precio],
  previo,
  sesion: "2026-12-24",
});
const serieTotalFake = (precio: string) => ({
  d: ["2024-01-01", "2026-12-24"],
  t: ["", ""],
  p: ["50", precio],
  previo: null,
  sesion: "2026-12-24",
});
const responderSegunRuta = (ruta: string, empresa: EmpresaFichaSeguimiento = KO) => {
  if (ruta.includes("/serie?per=dia")) return Promise.resolve(serieDiaFake(String(empresa.precio ?? "100")));
  if (ruta.includes("/serie?per=total")) return Promise.resolve(serieTotalFake(String(empresa.precio ?? "100")));
  if (ruta.includes("/empresas/RIVN")) return Promise.resolve(RIVN);
  return Promise.resolve(empresa);
};

beforeEach(() => {
  idiomaPrueba.valor = "es";
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  reiniciarCapasParaTest();
  invalidar(
    "seguimiento:empresa-serie:KO:dia", "seguimiento:empresa-serie:KO:total",
    "seguimiento:empresa-serie:RIVN:dia", "seguimiento:empresa-serie:RIVN:total",
  );
  window.history.replaceState({}, "", "/mias?vista=seguimiento");
  llamarMock.mockReset();
  llamarMock.mockImplementation((ruta: string) => responderSegunRuta(String(ruta)));
  caja = document.createElement("div");
  document.body.appendChild(caja);
  root = createRoot(caja);
});

afterEach(() => {
  act(() => root.unmount());
  caja.remove();
  vi.useRealTimers();
  reiniciarCapasParaTest();
});

const texto = () => (caja.textContent ?? "").replace(/\u00A0/g, " ");

describe("EmpresaSeguimiento", () => {
  it("muestra caso completo tipo KO, Notas de Vennett sin Jev, sin marcadores de sector y explicaciones con sus cifras", () => {
    act(() => {
      root.render(
        <ContenidoEmpresa empresa={KO} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    const titulos = [...caja.querySelectorAll(".em-bloque-t")].map((n) => n.textContent);
    expect(titulos).toEqual([
      "Notas de Vennett",
      "Cotización",
      "Precio y beneficios",
      "Negocio",
      "Deuda",
      "Dividendo",
    ]);
    expect(texto()).not.toMatch(/jev/i);
    expect(caja.querySelector(".em-med")).toBeNull();
    expect(texto()).toContain("95,94");
    expect(texto()).toContain("Sector 21,8");

    // Los seis periodos siempre están, sin depender del histórico disponible
    expect([...caja.querySelectorAll(".fi-periodo-btn")].map((b) => b.textContent)).toEqual(["1D", "1S", "1M", "1A", "5A", "TODO"]);
    expect(caja.querySelector(".fi-periodo-btn.activo")?.textContent).toBe("1D");

    // Abrir explicación ? de PER: cita la cifra de la empresa y mediana de las grandes del sector
    const btnPer = caja.querySelector<HTMLButtonElement>('button[aria-label="Qué es PER"]')!;
    act(() => btnPer.click());
    const dialogo = caja.querySelector("dialog.hoja-liga");
    expect(dialogo?.textContent?.replace(/\u00A0/g, " ")).toContain("28,4");
    expect(dialogo?.textContent?.replace(/\u00A0/g, " ")).toContain("mediana de las grandes de su sector está en 21,8");
    expect(leerPila().at(-1)?.startsWith("hoja:")).toBe(true);

    // Ver más datos despliega los extras
    act(() => (caja.querySelector(".em-vermas") as HTMLButtonElement).click());
    expect(texto()).toContain("Capitalización");
    expect(texto()).toContain("Beneficio por acción");
    expect(texto()).toContain("Ver menos datos");
  });

  it("empresa con pérdidas, sin dividendo y sin notas oculta Notas de Vennett, PER, PEG y Dividendo", () => {
    act(() => {
      root.render(
        <ContenidoEmpresa empresa={RIVN} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    const titulos = [...caja.querySelectorAll(".em-bloque-t")].map((n) => n.textContent);
    expect(titulos).toEqual(["Cotización", "Precio y beneficios", "Negocio", "Deuda"]);
    expect(texto()).not.toContain("Notas de Vennett");
    expect(texto()).not.toContain("PER previsto");
    expect(texto()).not.toContain("Dividendo");
    expect(texto()).toContain("Precio / valor contable");
    // Historia corta: aun así se pinta la fila completa de periodos
    expect([...caja.querySelectorAll(".fi-periodo-btn")].map((b) => b.textContent)).toEqual(["1D", "1S", "1M", "1A", "5A", "TODO"]);
    // En Ver más no debe salir PEG cuando bpa <= 0
    act(() => (caja.querySelector(".em-vermas") as HTMLButtonElement).click());
    expect(texto()).not.toContain("PEG");
  });

  it("historia cargando muestra esqueleto y reintenta a los 3, 6 y 12 s y luego se detiene", async () => {
    vi.useFakeTimers();
    const cargandoEmp: EmpresaFichaSeguimiento = { ...KO, historia: "cargando", serie: [] };
    llamarMock.mockResolvedValue(cargandoEmp);

    let pagina: PaginaPosicion = 1;
    await act(async () => {
      root.render(
        <VistaPosicionEmpresa
          ticker="KO"
          titulo="The Coca-Cola Company"
          carteraNombre="Mi cartera"
          movil
          pagina={pagina}
          onPagina={(p) => { pagina = p; }}
          onVolver={() => {}}
          onAddCompra={() => {}}
        >
          <div>Posicion</div>
        </VistaPosicionEmpresa>,
      );
      await Promise.resolve();
    });

    expect(caja.querySelector(".em-graf-esq")).toBeTruthy();
    expect(texto()).toContain("Notas de Vennett");
    expect(llamarMock).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(3_000); await Promise.resolve(); });
    expect(llamarMock).toHaveBeenCalledTimes(2);
    await act(async () => { vi.advanceTimersByTime(6_000); await Promise.resolve(); });
    expect(llamarMock).toHaveBeenCalledTimes(3);
    await act(async () => { vi.advanceTimersByTime(12_000); await Promise.resolve(); });
    expect(llamarMock).toHaveBeenCalledTimes(4);
    await act(async () => { vi.advanceTimersByTime(30_000); await Promise.resolve(); });
    expect(llamarMock).toHaveBeenCalledTimes(4);

    // Si en un reintento llega lista, aparece la gráfica y cesa el polling
    llamarMock.mockReset();
    const cargandoMsft: EmpresaFichaSeguimiento = { ...KO, ticker: "MSFT", historia: "cargando", serie: [] };
    const listaMsft: EmpresaFichaSeguimiento = { ...KO, ticker: "MSFT" };
    llamarMock
      .mockResolvedValueOnce(cargandoMsft)
      .mockResolvedValueOnce(listaMsft)
      .mockResolvedValueOnce(serieDiaFake("95.94"));
    await act(async () => {
      root.render(
        <VistaPosicionEmpresa
          ticker="MSFT"
          titulo="Microsoft"
          carteraNombre="Mi cartera"
          movil
          pagina={1}
          onPagina={() => {}}
          onVolver={() => {}}
          onAddCompra={() => {}}
        >
          <div>Posicion</div>
        </VistaPosicionEmpresa>,
      );
      await Promise.resolve();
    });
    expect(caja.querySelector(".em-graf-esq")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(3_000); await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect(caja.querySelector(".mi-curva-svg")).toBeTruthy();
    expect(llamarMock.mock.calls.filter(([r]) => !String(r).includes("/serie")).length).toBe(2);
  });

  it("historia no_disponible no pinta gráfica ni hueco vacío", () => {
    const sinHistoria: EmpresaFichaSeguimiento = { ...KO, historia: "no_disponible", serie: [] };
    act(() => {
      root.render(
        <ContenidoEmpresa empresa={sinHistoria} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    expect(caja.querySelector(".mi-curva-svg")).toBeNull();
    expect(caja.querySelector(".em-graf-esq")).toBeNull();
    expect(caja.querySelector(".em-graf-wrap")).toBeNull();
    expect(texto()).toContain("Notas de Vennett");
  });

  it("soporta puntos, teclado ArrowRight/ArrowLeft y no pelea con el arrastre de la gráfica", async () => {
    llamarMock.mockImplementation((ruta: string) => responderSegunRuta(String(ruta)));
    const onPagina = vi.fn();
    await act(async () => {
      root.render(
        <VistaPosicionEmpresa
          ticker="KO"
          titulo="The Coca-Cola Company"
          carteraNombre="Mi cartera"
          movil
          pagina={0}
          onPagina={onPagina}
          onVolver={() => {}}
          onAddCompra={() => {}}
        >
          <div>Tu posicion</div>
        </VistaPosicionEmpresa>,
      );
      await Promise.resolve();
    });
    const puntos = caja.querySelector<HTMLDivElement>(".em-dots-bar .pg-puntos")!;
    act(() => { puntos.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(onPagina).toHaveBeenCalledWith(1);
    act(() => { puntos.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); });
    expect(onPagina).toHaveBeenCalledWith(0);
  });

  it("el scroll del paginador posicion <-> empresa no reescribe scrollLeft en mitad del gesto", async () => {
    llamarMock.mockImplementation((ruta: string) => responderSegunRuta(String(ruta)));
    const { useState } = await import("react");
    function Envoltorio() {
      const [pagina, setPagina] = useState<0 | 1>(0);
      return (
        <VistaPosicionEmpresa
          ticker="KO"
          titulo="The Coca-Cola Company"
          carteraNombre="Mi cartera"
          movil
          pagina={pagina}
          onPagina={setPagina}
          onVolver={() => {}}
          onAddCompra={() => {}}
        >
          <div>Tu posicion</div>
        </VistaPosicionEmpresa>
      );
    }
    await act(async () => {
      root.render(<Envoltorio />);
      await Promise.resolve();
    });
    const paginador = caja.querySelector<HTMLDivElement>(".em-paginador")!;
    Object.defineProperty(paginador, "clientWidth", { value: 346, configurable: true });
    let scrollActual = 180;
    const escrituras: number[] = [];
    Object.defineProperty(paginador, "scrollLeft", {
      configurable: true,
      get: () => scrollActual,
      set: (v: number) => { escrituras.push(v); scrollActual = v; },
    });
    await act(async () => {
      paginador.dispatchEvent(new Event("scroll"));
      await Promise.resolve();
    });
    expect(escrituras).toEqual([]);
    expect(scrollActual).toBe(180);
  });

  it("orden de atrás: primero cierra la hoja ? y luego la capa de empresa", async () => {
    const { empujarCapa, cerrarCapaPrefijo } = await import("@/lib/liga/capas");
    empujarCapa("seg:lista:l1", "/mias?vista=seguimiento&lista=l1");
    empujarCapa("seg:emp:KO", "/mias?vista=seguimiento&lista=l1&empresa=KO");
    expect(leerPila()).toEqual(["seg:lista:l1", "seg:emp:KO"]);

    act(() => {
      root.render(
        <ContenidoEmpresa empresa={KO} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    act(() => caja.querySelector<HTMLButtonElement>('button[aria-label="Qué es PER"]')!.click());
    expect(leerPila()).toHaveLength(3);
    expect(leerPila()[2]?.startsWith("hoja:")).toBe(true);

    const backSpy = vi.spyOn(window.history, "back").mockImplementation(() => {});
    try {
      expect(cerrarCapaPrefijo("hoja:")).toBe(true);
      expect(backSpy).toHaveBeenCalledTimes(1);
    } finally {
      backSpy.mockRestore();
    }
  });

  it("traduce el sector y limpia nombres legales largos cuando falta corto", async () => {
    const { nombreEmpresaCorto } = await import("./nombres");
    expect(nombreEmpresaCorto(null, "Coca-Cola Company (The)", "KO")).toBe("Coca-Cola");
    expect(nombreEmpresaCorto(null, "Apple Inc.", "AAPL")).toBe("Apple");
    expect(nombreEmpresaCorto(null, "ASML Holding N.V. - New York Registry Shares", "ASML")).toBe("ASML Holding");

    const enSector: EmpresaFichaSeguimiento = {
      ...KO,
      corto: null,
      nombre: "Coca-Cola Company (The)",
      sector: "Consumer Defensive",
    };
    act(() => {
      root.render(
        <ContenidoEmpresa empresa={enSector} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    expect(texto()).toContain("KO · Consumo defensivo");
    expect(texto()).not.toContain("Consumer Defensive");
    expect(texto()).toContain("Media de 50 días");
    expect(texto()).toContain("Media de 200 días");
  });

  it("no pinta menos en un cero redondeado: -0,04 da 0,0 % y -0,06 da −0,1 %", () => {
    const filaDe = (etiqueta: string) => [...caja.querySelectorAll("li.em-fila")]
      .find((li) => li.querySelector(".em-fila-nom")?.textContent === etiqueta)!;
    const casiCero = {
      ...KO,
      metricas: {
        ...KO.metricas!,
        margen_neto: { valor: "-0.04", sector: "-0.06" },
        caja_libre: { valor: "-0.04", sector: null },
      },
    };
    act(() => {
      root.render(
        <ContenidoEmpresa empresa={casiCero} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    const margen = filaDe("Margen neto");
    expect(margen.querySelector(".em-fila-val")?.textContent?.replace(/\u00A0/g, " ")).toBe("0,0 %");
    expect(margen.querySelector(".em-sub-txt")?.textContent?.replace(/\u00A0/g, " ")).toContain("−0,1 %");

    const seis = {
      ...KO,
      metricas: {
        ...KO.metricas!,
        margen_neto: { valor: "-0.06", sector: "-0.04" },
      },
    };
    act(() => {
      root.render(
        <ContenidoEmpresa empresa={seis} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    const margenSeis = filaDe("Margen neto");
    expect(margenSeis.querySelector(".em-fila-val")?.textContent?.replace(/\u00A0/g, " ")).toBe("−0,1 %");
    expect(margenSeis.querySelector(".em-sub-txt")?.textContent?.replace(/\u00A0/g, " ")).toContain("0,0 %");

    act(() => { caja.querySelector<HTMLButtonElement>(".em-vermas")?.click(); });
    const cajaLibre = filaDe("Caja libre");
    expect(cajaLibre.querySelector(".em-fila-val")?.textContent?.replace(/\u00A0/g, " ")).not.toContain("−");
  });

  it.each([
    ["en sesión", "2026-12-24T17:00:00Z", false],
    ["en fin de semana", "2026-12-26T17:00:00Z", true],
    ["antes de abrir", "2026-12-28T12:00:00Z", true],
  ])("%s, el rótulo del cierre depende del día de la sesión y no del precio relleno", async (_, ahora, rotulo) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(ahora) });
    const empresa = { ...KO, precio: "90.00", precio_dia: "2026-12-23" };
    llamarMock.mockImplementation((ruta: string) => responderSegunRuta(String(ruta), empresa));
    await act(async () => {
      root.render(
        <ContenidoEmpresa
          empresa={empresa}
          cargando={false}
          error={null}
          onReintentar={() => {}}
          escritorio={false}
          precioVivo="90.00"
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    const fecha = caja.querySelector(".em-hero-fecha")?.textContent ?? "";
    if (rotulo) expect(fecha).toMatch(/Cierre del.*24/);
    else expect(fecha).toBe("");
  });

  it("en 1D el último punto y el precio grande son el precio vivo y coinciden con la posición", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T17:00:00Z") });
    const conPrecio = { ...KO, precio: "90.00", precio_dia: "2026-12-24" };
    const precioPosicion = precioActual({
      precio: "95.94", acciones: "10", valor: "959.40",
    } as unknown as Posicion)!;
    llamarMock.mockImplementation((ruta: string) => {
      if (ruta.includes("/serie?per=dia")) return Promise.resolve(serieDiaFake("95.94", "94.50"));
      if (ruta.includes("/serie?per=total")) return Promise.resolve(serieTotalFake("95.94"));
      return Promise.resolve(conPrecio);
    });
    await act(async () => {
      root.render(
        <ContenidoEmpresa
          empresa={conPrecio}
          cargando={false}
          error={null}
          onReintentar={() => {}}
          escritorio={false}
          precioVivo={precioPosicion}
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(caja.querySelector(".fi-periodo-btn.activo")?.textContent).toBe("1D");
    const grafico = caja.querySelector<HTMLElement>(".mi-curva-svg");
    expect(grafico).not.toBeNull();
    act(() => grafico!.focus());
    expect(caja.querySelector(".sg-lectura-precio")?.textContent?.replace(/\u00A0/g, " ")).toContain("95,94");
    expect(caja.querySelector(".em-hero-precio")?.textContent?.replace(/\u00A0/g, " ")).toContain("95,94");
    expect(texto()).not.toContain("90,00");
    expect(texto()).not.toContain("Cierre del");
  });

  it("sin precio vivo usa el último cierre y solo entonces enseña la fecha del cierre", async () => {
    const conCierre = { ...KO, precio: "90.00", precio_dia: "2026-12-24" };
    llamarMock.mockImplementation((ruta: string) => {
      if (ruta.includes("/serie?per=dia")) return Promise.resolve(serieDiaFake("90.00", "89.50"));
      if (ruta.includes("/serie?per=total")) return Promise.resolve(serieTotalFake("90.00"));
      return Promise.resolve(conCierre);
    });
    await act(async () => {
      root.render(
        <ContenidoEmpresa
          empresa={conCierre}
          cargando={false}
          error={null}
          onReintentar={() => {}}
          escritorio={false}
          precioVivo={null}
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(caja.querySelector(".em-hero-precio")?.textContent?.replace(/\u00A0/g, " ")).toContain("90,00");
    expect(caja.querySelector(".em-hero-fecha")?.textContent).toContain("Cierre del");
  });

  it("un error en 1D deja Reintentar dentro de la gráfica y los demás periodos siguen funcionando", async () => {
    let intentos = 0;
    llamarMock.mockImplementation((ruta: string) => {
      if (String(ruta).includes("/serie?per=dia")) {
        intentos += 1;
        if (intentos === 1) return Promise.resolve("Fallo de red");
        return Promise.resolve(serieDiaFake("95.94"));
      }
      return responderSegunRuta(String(ruta));
    });
    await act(async () => {
      root.render(<ContenidoEmpresa empresa={KO} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => { await Promise.resolve(); });
    const graf = () => caja.querySelector(".em-graf-wrap")!;
    expect(graf().querySelector(".sg-graf-error")?.textContent).toContain("Fallo de red");
    const boton = (texto: string) => [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodo-btn")]
      .find((b) => b.textContent === texto)!;
    act(() => boton("1M").click());
    await act(async () => { await Promise.resolve(); });
    expect(boton("1M").getAttribute("aria-pressed")).toBe("true");
    expect(graf().querySelector(".mi-curva-svg")).not.toBeNull();
    act(() => boton("1D").click());
    await act(async () => { await Promise.resolve(); });
    expect(graf().querySelector(".sg-graf-error")).not.toBeNull();
    await act(async () => {
      graf().querySelector<HTMLButtonElement>(".sg-graf-reintentar")!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(intentos).toBe(2);
    expect(graf().querySelector(".mi-curva-svg")).not.toBeNull();
  });

  it("al cargar otro periodo atenúa la curva previa y una respuesta tardía no sustituye la actual", async () => {
    let resolverTotal!: (valor: unknown) => void;
    llamarMock.mockImplementation((ruta: string) => {
      if (String(ruta).includes("/serie?per=total")) {
        return new Promise((resolver) => { resolverTotal = resolver; });
      }
      return responderSegunRuta(String(ruta));
    });
    await act(async () => {
      root.render(<ContenidoEmpresa empresa={KO} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const boton = (texto: string) => [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodo-btn")]
      .find((b) => b.textContent === texto)!;
    expect(caja.querySelector(".mi-curva-svg")).not.toBeNull();
    await act(async () => {
      boton("TODO").click();
      await Promise.resolve();
    });
    expect(typeof resolverTotal).toBe("function");
    expect(caja.querySelector(".mi-curva.atenuada")).not.toBeNull();
    act(() => boton("1S").click());
    expect(boton("1S").getAttribute("aria-pressed")).toBe("true");
    expect(caja.querySelector(".mi-curva.atenuada")).toBeNull();
    const trazo = caja.querySelector(".mi-curva path.sg-linea")?.getAttribute("d");
    expect(trazo).toBeTruthy();
    await act(async () => {
      resolverTotal(serieTotalFake("50"));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(boton("1S").getAttribute("aria-pressed")).toBe("true");
    expect(caja.querySelector(".mi-curva path.sg-linea")?.getAttribute("d")).toBe(trazo);
  });

  it("en inglés el selector de empresa muestra 1D 1W 1M 1Y 5Y ALL con su aria completo", async () => {
    idiomaPrueba.valor = "en";
    await act(async () => {
      root.render(<ContenidoEmpresa empresa={KO} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const botones = [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodo-btn")];
    expect(botones.map((b) => b.textContent)).toEqual(["1D", "1W", "1M", "1Y", "5Y", "ALL"]);
    expect(botones[4]!.getAttribute("aria-label")).toBe("5Y, last five years");
    await act(async () => { await Promise.resolve(); });
    expect(caja.querySelector(".em-cambio-val")?.textContent).toContain("in 1D");
    await act(async () => {
      botones[5]!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(caja.querySelector(".em-cambio-val")?.textContent).toContain("in all time");
  });

  it("cambiar de empresa reinicia el periodo y cierra el popover", async () => {
    llamarMock.mockImplementation((ruta: string) => Promise.resolve(ruta.includes("RIVN") ? RIVN : KO));
    const props = { nombreFallback: "x", listaNombre: "Lista", movil: false, onVolver: () => {}, onOpciones: () => {} };
    await act(async () => {
      root.render(<VistaEmpresaLista ticker="KO" {...props} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const botonPeriodo = (texto: string) => [...caja.querySelectorAll<HTMLButtonElement>(".fi-periodo-btn")]
      .find((b) => b.textContent === texto)!;
    act(() => botonPeriodo("1A").click());
    expect(caja.querySelector(".fi-periodo-btn.activo")?.textContent).toBe("1A");
    act(() => caja.querySelector<HTMLButtonElement>('button[aria-label="Qué es PER"]')!.click());
    expect(caja.querySelector(".em-pop")).not.toBeNull();

    await act(async () => {
      root.render(<VistaEmpresaLista ticker="RIVN" {...props} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(texto()).toContain("RIVN");
    expect(caja.querySelector(".fi-periodo-btn.activo")?.textContent).toBe("1D");
    expect(caja.querySelector(".em-pop")).toBeNull();
  });

  it("W1: CLAVES_METRICAS_EMPRESA coincide exactamente con CLAVES_METRICAS del servidor", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const { CLAVES_METRICAS_EMPRESA } = await import("./seguimientoApi");
    const py = readFileSync(resolve(process.cwd(), "../backend/app/liga/hoja_empresa.py"), "utf8");
    const match = /CLAVES_METRICAS\s*=\s*\(([\s\S]*?)\)/.exec(py);
    expect(match).not.toBeNull();
    const backendKeys = [...match![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
    expect(backendKeys.length).toBeGreaterThan(0);
    expect(new Set(CLAVES_METRICAS_EMPRESA)).toEqual(new Set(backendKeys));
    expect(CLAVES_METRICAS_EMPRESA).toContain("beneficio_accion");
  });

  it("W1: usa beneficio_accion de la API para mostrar el BPA y ocultar PER/PEG con pérdidas", () => {
    act(() => {
      root.render(
        <ContenidoEmpresa empresa={KO} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    act(() => {
      const btn = [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes("Ver más datos"));
      btn?.click();
    });
    expect(texto()).toContain("Beneficio por acción");
    expect(texto()).toContain("3,38");

    act(() => {
      root.render(
        <ContenidoEmpresa empresa={RIVN} cargando={false} error={null} onReintentar={() => {}} escritorio={false} />,
      );
    });
    expect(texto()).not.toContain("PER previsto");
    expect(texto()).not.toMatch(/\bPER\b/);
    expect(texto()).not.toMatch(/\bPEG\b/);
  });

  it("W3: reintenta a 3, 6 y 12 s aunque falle un reintento, quita el esqueleto al final y no deja rechazos al abortar", async () => {
    vi.useFakeTimers();
    const rechazos: unknown[] = [];
    const onRechazo = (e: PromiseRejectionEvent) => { rechazos.push(e.reason); };
    window.addEventListener("unhandledrejection", onRechazo);
    const { useEmpresaSeguimiento } = await import("./EmpresaSeguimiento");
    function Sonda({ tk }: { tk: string | null }) {
      const { datos, cargando, error } = useEmpresaSeguimiento(tk);
      return <ContenidoEmpresa empresa={datos} cargando={cargando} error={error} onReintentar={() => {}} escritorio={false} />;
    }
    try {
      llamarMock
        .mockResolvedValueOnce({ ...KO, historia: "cargando", serie: [] })
        .mockResolvedValueOnce("Sin red")
        .mockRejectedValueOnce(new Error("red caída"))
        .mockResolvedValueOnce("Sin red");

      await act(async () => {
        root.render(<Sonda tk="KO" />);
        await Promise.resolve();
      });
      expect(llamarMock).toHaveBeenCalledTimes(1);
      expect(caja.querySelector(".em-graf-esq")).not.toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
      });
      expect(llamarMock).toHaveBeenCalledTimes(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(6_000);
      });
      expect(llamarMock).toHaveBeenCalledTimes(3);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000);
      });
      expect(llamarMock).toHaveBeenCalledTimes(4);
      expect(caja.querySelector(".em-graf-esq")).toBeNull();
      expect(texto()).toContain("KO · Consumo defensivo");
      expect(texto()).toContain("Notas de Vennett");

      // Al abortar un cambio de ticker con la petición en vuelo no queda rechazo sin capturar.
      let rechazarAbort: ((e: unknown) => void) | null = null;
      llamarMock.mockImplementationOnce((_ruta: string, opts?: { signal?: AbortSignal }) => (
        new Promise((_res, rej) => {
          rechazarAbort = rej;
          opts?.signal?.addEventListener("abort", () => {
            rej(new DOMException("The operation was aborted.", "AbortError"));
          }, { once: true });
        })
      ));
      await act(async () => {
        root.render(<Sonda tk="AAPL" />);
        await Promise.resolve();
      });
      await act(async () => {
        root.render(<Sonda tk={null} />);
        await Promise.resolve();
      });
      expect(rechazarAbort).not.toBeNull();
      expect(rechazos).toEqual([]);
    } finally {
      window.removeEventListener("unhandledrejection", onRechazo);
      vi.useRealTimers();
    }
  });
});
