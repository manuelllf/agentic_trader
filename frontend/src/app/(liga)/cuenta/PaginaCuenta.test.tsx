// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const media = vi.hoisted(() => ({ valor: null as boolean | null }));

vi.mock("../_ui/useMedia", () => ({ useMediaResuelta: () => media.valor }));
vi.mock("../_ui/BarraPestanas", () => ({ BarraPestanas: () => <nav className="tabbar" /> }));
vi.mock("next-intl", () => ({
  useTranslations: () => (clave: string) => clave,
  useLocale: () => "es",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/cuenta",
}));
vi.mock("@/components/Enlace", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) =>
      React.createElement("a", { href, ...resto }, children),
  };
});
vi.mock("../_sesion/SesionContext", () => ({
  useSesion: () => ({
    estado: "dentro", yo: { alias: "mia" }, yoFallo: false, refrescarYo: vi.fn(),
  }),
}));
vi.mock("./marco", async () => {
  const React = await import("react");
  const rutas = {
    inicio: "/cuenta", nombre: "/cuenta/nombre", clave: "/cuenta/clave",
    verificacion: "/cuenta/verificacion", avisos: "/cuenta/avisos",
    asistentes: "/cuenta/asistentes", legal: "/cuenta/legal",
    borrar: "/cuenta/borrar", plan: "/cuenta/plan",
  };
  return {
    ProveedorNavCuenta: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    BarraCuenta: ({ titulo }: { titulo: string }) =>
      React.createElement("header", { className: "cu-barra" }, titulo),
    CuerpoCuenta: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", { className: "cu-cuerpo" }, children),
    EsqueletoCuenta: () => React.createElement("div", { className: "cu-esqueleto" }),
    AvisoCuenta: () => null,
    RUTAS: rutas,
    TITULOS: {
      inicio: "app_cuenta_titulo", nombre: "app_cuenta_nombre_titulo", clave: "account_clave",
      verificacion: "account_titulo_verificacion", avisos: "account_avisos",
      asistentes: "app_cuenta_asistentes_titulo", legal: "account_legal",
      borrar: "account_titulo_borrar", plan: "account_grupo_plan",
    },
  };
});
vi.mock("./pantallas", async () => {
  const React = await import("react");
  const Menu = () => React.createElement("div", { className: "menu-inicio" }, "Menu");
  const Nombre = () => React.createElement("div", { className: "detalle-nombre" }, "Nombre");
  return {
    PANTALLAS: {
      inicio: Menu, nombre: Nombre, clave: Nombre, verificacion: Nombre,
      avisos: Nombre, asistentes: Nombre, legal: Nombre, borrar: Nombre, plan: Nombre,
    },
  };
});

import { PaginaCuenta } from "./PaginaCuenta";

let raiz: Root;
let caja: HTMLDivElement;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  media.valor = null;
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});

afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
});

describe("PaginaCuenta y el ancho", () => {
  it("sin medida resuelta pinta un esqueleto y no la vista movil", () => {
    act(() => { raiz.render(<PaginaCuenta pantalla="inicio" />); });
    expect(caja.querySelector(".cu-esqueleto")).not.toBeNull();
    expect(caja.querySelector(".menu-inicio")).toBeNull();
    expect(caja.querySelector(".cu-dos")).toBeNull();
    expect(caja.querySelector(".tabbar")).not.toBeNull();
  });

  it("sin medida resuelta una subpantalla no lleva barra de pestanas", () => {
    act(() => { raiz.render(<PaginaCuenta pantalla="nombre" />); });
    expect(caja.querySelector(".cu-esqueleto")).not.toBeNull();
    expect(caja.querySelector(".tabbar")).toBeNull();
  });

  it("en escritorio pinta el menu lateral y el detalle; en movil, el contenido sin menu lateral", () => {
    media.valor = true;
    act(() => { raiz.render(<PaginaCuenta pantalla="inicio" />); });
    expect(caja.querySelector(".cu-menu-lateral .menu-inicio")).not.toBeNull();
    expect(caja.querySelector(".cu-panel .detalle-nombre")).not.toBeNull();
    act(() => { raiz.unmount(); });
    raiz = createRoot(caja);

    media.valor = false;
    act(() => { raiz.render(<PaginaCuenta pantalla="inicio" />); });
    expect(caja.querySelector(".menu-inicio")).not.toBeNull();
    expect(caja.querySelector(".cu-menu-lateral")).toBeNull();
    expect(caja.querySelector(".cu-panel")).toBeNull();
  });
});
