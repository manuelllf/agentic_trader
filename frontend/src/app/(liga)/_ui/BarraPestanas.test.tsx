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
