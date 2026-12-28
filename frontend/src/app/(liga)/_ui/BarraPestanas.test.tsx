// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import comunes from "@vennett/textos/messages/es/common.json";
import cuenta from "@vennett/textos/messages/es/account.json";
import { BarraPestanas } from "./BarraPestanas";
import * as navegacionMod from "./navegacionLiga";
import { precargar } from "@/lib/liga/cache";
import { getMercadoAmpliado, misEstrategias } from "@/lib/liga/api";

const mensajes = { ...comunes, ...cuenta };

vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
vi.mock("@/lib/liga/cache", () => ({ precargar: vi.fn() }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  (navegacionMod as { reiniciarPendienteParaPruebas?: () => void }).reiniciarPendienteParaPruebas?.();
  sesion.estado = "fuera";
  sesion.yo = { admin: false, aal2: false };
  sesion.cerrarSesion.mockClear();
  localStorage.clear();
  delete document.documentElement.dataset.barra;
  vi.restoreAllMocks();
});

const navegacion = vi.hoisted(() => ({ ruta: "/cuenta", busqueda: "", prefetch: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => navegacion.ruta,
  useRouter: () => ({ prefetch: navegacion.prefetch, push: navegacion.push }),
  useSearchParams: () => new URLSearchParams(navegacion.busqueda),
}));
const sesion = vi.hoisted(() => ({
  estado: "fuera", yo: { admin: false, aal2: false }, cerrarSesion: vi.fn(async () => {}),
}));
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => sesion }));
const enlace = vi.hoisted(() => ({ pendiente: false }));
vi.mock("next/link", async (original) => ({
  ...await original<typeof import("next/link")>(),
  useLinkStatus: () => ({ pending: enlace.pendiente }),
}));

const pintar = () => renderToStaticMarkup(
  <NextIntlClientProvider locale="es" messages={mensajes}><BarraPestanas /></NextIntlClientProvider>,
);

describe("BarraPestanas", () => {
  it("la pestaña Mías conserva vista=seguimiento si la dirección la trae", () => {
    navegacion.ruta = "/mias";
    navegacion.busqueda = "vista=seguimiento";
    const html = pintar();
    expect(html).toContain('href="/mias?vista=seguimiento"');
    navegacion.busqueda = "";
  });

  it("no precarga al montar y sí al acercar el ratón a una pestaña", () => {
    sesion.estado = "dentro";
    navegacion.ruta = "/liga";
    navegacion.prefetch.mockClear();
    vi.mocked(precargar).mockClear();
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(<NextIntlClientProvider locale="es" messages={mensajes}>
        <BarraPestanas />
      </NextIntlClientProvider>));
      expect(vi.mocked(precargar)).not.toHaveBeenCalled();
      const mias = contenedor.querySelector<HTMLAnchorElement>('a[href="/mias"]')!;
      act(() => { mias.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
      expect(vi.mocked(precargar)).toHaveBeenCalledWith("mis-estrategias", misEstrategias);
      expect(navegacion.prefetch).toHaveBeenCalledWith("/mias");
      vi.mocked(precargar).mockClear();
      const crear = contenedor.querySelector<HTMLAnchorElement>('a[href="/crear"]')!;
      act(() => { crear.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); });
      expect(vi.mocked(precargar)).toHaveBeenCalledWith("mercado-ampliado", getMercadoAmpliado);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });
  it("al tocar una pestaña inactiva se marca pendiente y el segundo toque no navega otra vez", () => {
    sesion.estado = "fuera";
    navegacion.ruta = "/privadas";
    navegacion.push.mockClear();
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(<NextIntlClientProvider locale="es" messages={mensajes}>
        <BarraPestanas />
      </NextIntlClientProvider>));
      const liga = contenedor.querySelector<HTMLAnchorElement>('a[href="/liga"]')!;
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).toHaveBeenCalledTimes(1);
      expect(liga.querySelector('[aria-busy="true"]')).not.toBeNull();
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).toHaveBeenCalledTimes(1);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });
  it("pulsar la pestaña ya activa no enciende aria-busy aunque el enlace esté pendiente", () => {
    sesion.estado = "fuera";
    navegacion.ruta = "/liga";
    enlace.pendiente = true;
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    try {
      act(() => raiz.render(<NextIntlClientProvider locale="es" messages={mensajes}>
        <BarraPestanas />
      </NextIntlClientProvider>));
      const liga = contenedor.querySelector<HTMLAnchorElement>('a[href="/liga"]')!;
      act(() => { liga.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(liga.querySelector('[aria-busy="true"]')).toBeNull();
    } finally {
      enlace.pendiente = false;
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });
  it.each(["/cuenta", "/cuenta/seguridad"])("muestra Cuenta y la marca activa en %s", (ruta) => {
    navegacion.ruta = ruta;
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="es" messages={mensajes}>
        <BarraPestanas />
      </NextIntlClientProvider>,
    );
    const contenedor = document.createElement("div");
    contenedor.innerHTML = html;
    const enlaces = Array.from(contenedor.querySelectorAll("nav > a"), enlace => enlace.outerHTML);
    expect(enlaces).toHaveLength(5);
    const cuenta = enlaces.find((enlace) => enlace.includes('href="/cuenta"'));
    expect(cuenta).toContain("Cuenta");
    // Cuenta es la quinta pestaña también en móvil, como en la app.
    expect(cuenta).toContain('aria-current="page"');
    expect(enlaces.filter((enlace) => enlace.includes('aria-current="page"'))).toHaveLength(1);
  });
});

describe("deslizar sobre la barra", () => {
  const RECT = { x: 16, y: 700, left: 16, top: 700, right: 330, bottom: 758, width: 314, height: 58, toJSON: () => ({}) } as DOMRect;
  const RECT_PASTILLA = { x: 20, y: 704, left: 20, top: 704, right: 81.2, bottom: 754, width: 61.2, height: 50, toJSON: () => ({}) } as DOMRect;
  const CENTROS = [50.6, 111.8, 173, 234.2, 295.4];

  const puntero = (tipo: string, x: number, y = 730, id = 1) => {
    const ev = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(ev, "pointerId", { value: id });
    Object.defineProperty(ev, "pointerType", { value: "touch" });
    return ev;
  };
  const esperar = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };

  const montar = () => {
    navegacion.ruta = "/liga";
    navegacion.push.mockClear();
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    act(() => raiz.render(<NextIntlClientProvider locale="es" messages={mensajes}><BarraPestanas /></NextIntlClientProvider>));
    const nav = contenedor.querySelector("nav")!;
    nav.getBoundingClientRect = () => RECT;
    const pastilla = contenedor.querySelector<HTMLSpanElement>(".barra-pastilla")!;
    pastilla.getBoundingClientRect = () => RECT_PASTILLA;
    return { contenedor, raiz, nav, pastilla };
  };

  it("un toque normal navega como siempre, sin pasar por el deslizamiento", async () => {
    const { raiz, nav, contenedor } = montar();
    try {
      const privadas = contenedor.querySelector<HTMLAnchorElement>('a[href="/privadas"]')!;
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[1]!)); });
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[1]!)); });
      act(() => { privadas.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).toHaveBeenCalledWith("/privadas");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("al deslizar y soltar sobre otra pestaña navega una sola vez, tras asentar, y el clic natural muere", async () => {
    const { raiz, nav, pastilla, contenedor } = montar();
    try {
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[2]!)); });
      await esperar(60);
      expect(pastilla.style.transform).toContain("scale(1.08)");
      expect(contenedor.querySelectorAll("a.bajo-pastilla")).toHaveLength(1);
      expect(contenedor.querySelector('a[href="/crear"]')!.classList.contains("bajo-pastilla")).toBe(true);
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[2]!)); });
      // El clic que el navegador dispara al soltar no navega: manda el asiento.
      act(() => { contenedor.querySelector<HTMLAnchorElement>('a[href="/crear"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).not.toHaveBeenCalled();
      await esperar(420);
      expect(navegacion.push).toHaveBeenCalledTimes(1);
      expect(navegacion.push).toHaveBeenCalledWith("/crear");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("soltar más de 60 px por encima de la barra cancela sin navegar", async () => {
    const { raiz, nav, contenedor } = montar();
    try {
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[2]!)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[2]!, 610)); });
      await esperar(420);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("pointercancel cancela sin navegar", async () => {
    const { raiz, nav, contenedor } = montar();
    try {
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[3]!)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointercancel", CENTROS[3]!)); });
      await esperar(420);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("soltar sobre la pestaña actual no navega", async () => {
    const { raiz, nav, contenedor } = montar();
    try {
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[0]! + 14)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[0]! + 2)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[0]! + 2)); });
      await esperar(420);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("aguantar 180 ms suelta y escala la pastilla y pide expandir la cápsula", async () => {
    const { raiz, nav, pastilla, contenedor } = montar();
    try {
      let expandio = false;
      nav.addEventListener("capsula-expandir", () => { expandio = true; });
      const captura = vi.fn();
      nav.setPointerCapture = captura;
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      expect(captura).not.toHaveBeenCalled();
      await esperar(210);
      expect(captura).toHaveBeenCalledWith(1);
      expect(expandio).toBe(true);
      expect(pastilla.style.transform).toContain("scale(1.08)");
      expect(nav.classList.contains("deslizando")).toBe(true);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("un segundo dedo cancela el deslizamiento sin navegar", async () => {
    const { raiz, nav, contenedor } = montar();
    try {
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!, 730, 1)); });
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[2]!, 730, 1)); });
      await esperar(40);
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[4]!, 730, 2)); });
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[2]!, 730, 1)); });
      await esperar(420);
      expect(navegacion.push).not.toHaveBeenCalled();
      expect(nav.classList.contains("deslizando")).toBe(false);
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("impide el menú contextual en la barra y el toque rápido no captura el puntero", () => {
    const { raiz, nav, contenedor } = montar();
    try {
      const captura = vi.fn();
      nav.setPointerCapture = captura;
      const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      act(() => { nav.dispatchEvent(menu); });
      expect(menu.defaultPrevented).toBe(true);
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[1]!)); });
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[1]!)); });
      expect(captura).not.toHaveBeenCalled();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("con movimiento reducido la pastilla salta de pestaña en pestaña sin escalar y el clic natural muere", async () => {
    vi.stubGlobal("matchMedia", (consulta: string) => ({
      matches: consulta.includes("reduce"),
      media: consulta,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }));
    try {
      const { raiz, nav, pastilla, contenedor } = montar();
      try {
        act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
        act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[2]!)); });
        await esperar(60);
        expect(pastilla.style.transform).not.toContain("1.08");
        act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[2]!)); });
        act(() => { contenedor.querySelector<HTMLAnchorElement>('a[href="/crear"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
        await esperar(80);
        expect(navegacion.push).toHaveBeenCalledTimes(1);
        expect(navegacion.push).toHaveBeenCalledWith("/crear");
      } finally {
        act(() => raiz.unmount());
        contenedor.remove();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("al deslizar rápido y soltar antes del siguiente marco navega a la pestaña de suelta", async () => {
    const { raiz, nav, contenedor } = montar();
    try {
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[3]!)); });
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[3]!)); });
      await esperar(420);
      expect(navegacion.push).toHaveBeenCalledTimes(1);
      expect(navegacion.push).toHaveBeenCalledWith("/mias");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("mantener pulsada la pestaña activa 250 ms sin mover y soltar sube arriba", async () => {
    const { raiz, nav, contenedor } = montar();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      const activa = contenedor.querySelector<HTMLAnchorElement>('a[href="/liga"]')!;
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      await esperar(250);
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[0]!)); });
      act(() => { activa.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(scrollTo).toHaveBeenCalledWith(0, 0);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("mantener pulsada la barra y mover a otra pestaña navega al soltar", async () => {
    const { raiz, nav, contenedor } = montar();
    try {
      const crear = contenedor.querySelector<HTMLAnchorElement>('a[href="/crear"]')!;
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      await esperar(250);
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[2]!)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[2]!)); });
      act(() => { crear.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      await esperar(420);
      expect(navegacion.push).toHaveBeenCalledTimes(1);
      expect(navegacion.push).toHaveBeenCalledWith("/crear");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("si la ruta deja de tener pestaña activa a mitad del gesto, el siguiente deslizamiento funciona", async () => {
    const { raiz, nav, contenedor } = montar();
    const irA = (ruta: string) => {
      navegacion.ruta = ruta;
      act(() => raiz.render(<NextIntlClientProvider locale="es" messages={mensajes}><BarraPestanas /></NextIntlClientProvider>));
    };
    try {
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      await esperar(250);
      irA("/entrar");
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[0]!)); });
      irA("/liga");
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[2]!)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[2]!)); });
      await esperar(420);
      expect(navegacion.push).toHaveBeenCalledTimes(1);
      expect(navegacion.push).toHaveBeenCalledWith("/crear");
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });

  it("mover fuera de la pestaña inicial y volver a ella no dispara clic al soltar", async () => {
    const { raiz, nav, contenedor } = montar();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      const activa = contenedor.querySelector<HTMLAnchorElement>('a[href="/liga"]')!;
      act(() => { nav.dispatchEvent(puntero("pointerdown", CENTROS[0]!)); });
      await esperar(250);
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[2]!)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointermove", CENTROS[0]!)); });
      await esperar(60);
      act(() => { nav.dispatchEvent(puntero("pointerup", CENTROS[0]!)); });
      act(() => { activa.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      await esperar(420);
      expect(scrollTo).not.toHaveBeenCalled();
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally {
      act(() => raiz.unmount());
      contenedor.remove();
    }
  });
});

describe("pestaña activa: raíz sube, subpantalla navega", () => {
  const montarEn = (ruta: string, busqueda = "", idioma: "es" | "en" = "es") => {
    navegacion.ruta = ruta;
    navegacion.busqueda = busqueda;
    navegacion.push.mockClear();
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    const raiz = createRoot(contenedor);
    act(() => raiz.render(
      <NextIntlClientProvider locale={idioma} messages={mensajes}><BarraPestanas /></NextIntlClientProvider>,
    ));
    const enlace = (href: string) => contenedor.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!;
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    scrollTo.mockClear();
    return {
      enlace,
      scrollTo,
      cerrar: () => {
        act(() => raiz.unmount());
        contenedor.remove();
      },
    };
  };

  it("en /liga la pestaña Liga sube arriba sin navegar", () => {
    const h = montarEn("/liga");
    try {
      act(() => { h.enlace("/liga").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(h.scrollTo).toHaveBeenCalledWith(0, 0);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally { h.cerrar(); }
  });

  it("en una subpantalla la pestaña activa navega a la raiz de su seccion", () => {
    for (const [ruta, href, destino] of [
      ["/ficha/e1", "/liga", "/liga"],
      ["/crear/e2", "/crear", "/crear"],
      ["/privadas/e3", "/privadas", "/privadas"],
    ] as const) {
      sessionStorage.clear();
      const h = montarEn(ruta);
      try {
        act(() => { h.enlace(href).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
        expect(navegacion.push).toHaveBeenCalledWith(destino);
        expect(h.scrollTo).not.toHaveBeenCalled();
      } finally { h.cerrar(); }
    }
  });

  it("una ficha abierta desde Mias lleva a Mias al pulsar su pestaña activa", async () => {
    const { guardarVolver } = await import("@/lib/liga/volver");
    guardarVolver("Mías", "/mias", "e-mias");
    const h = montarEn("/ficha/e-mias");
    try {
      act(() => { h.enlace("/mias").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).toHaveBeenCalledWith("/mias");
      expect(h.scrollTo).not.toHaveBeenCalled();
    } finally {
      sessionStorage.clear();
      h.cerrar();
    }
  });

  it("en /mias?vista=seguimiento la pestaña Mias sube arriba sin navegar", () => {
    const h = montarEn("/mias", "vista=seguimiento");
    try {
      act(() => { h.enlace("/mias?vista=seguimiento").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(h.scrollTo).toHaveBeenCalledWith(0, 0);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally { h.cerrar(); }
  });

  it("con prefijo /en la raiz sube y la subpantalla navega en ingles", () => {
    const raiz = montarEn("/en/liga", "", "en");
    try {
      act(() => { raiz.enlace("/en/liga").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(raiz.scrollTo).toHaveBeenCalledWith(0, 0);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally { raiz.cerrar(); }

    const sub = montarEn("/en/ficha/e1", "", "en");
    try {
      act(() => { sub.enlace("/en/liga").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(navegacion.push).toHaveBeenCalledWith("/en/liga");
      expect(sub.scrollTo).not.toHaveBeenCalled();
    } finally { sub.cerrar(); }
  });

  it("en escritorio /liga?ficha=e1 pulsar Liga sube arriba sin cerrar la ficha", () => {
    const h = montarEn("/liga", "ficha=e1");
    try {
      act(() => { h.enlace("/liga").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
      expect(h.scrollTo).toHaveBeenCalledWith(0, 0);
      expect(navegacion.push).not.toHaveBeenCalled();
    } finally { h.cerrar(); }
  });
});
