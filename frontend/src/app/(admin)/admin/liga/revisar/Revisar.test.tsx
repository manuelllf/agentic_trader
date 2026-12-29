// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "@vennett/textos/messages/es/admin.json";
import panel from "@vennett/textos/messages/es/panelContenido.json";
import common from "@vennett/textos/messages/es/common.json";
import { ApiError, get, post } from "@/lib/api";
vi.mock("@/lib/api", () => ({ get: vi.fn(), post: vi.fn(), ApiError: class extends Error {} }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mensajes = { ...admin, ...panel, ...common };
// jsdom no trae el diálogo modal.
HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
let raiz: Root | undefined;
let contenedor: HTMLDivElement;
afterEach(() => { if (raiz) act(() => raiz!.unmount()); raiz = undefined; contenedor?.remove(); vi.clearAllMocks(); });
async function montar(children: ReactNode) {
  contenedor = document.createElement("div"); document.body.append(contenedor); raiz = createRoot(contenedor);
  await act(async () => { raiz!.render(<NextIntlClientProvider locale="es" messages={mensajes}>{children}</NextIntlClientProvider>); });
}
import Revisar from "./page";
const nav = vi.hoisted(() => ({ vista: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(nav.vista), useRouter: () => ({ replace: nav.replace }) }));
const error = { id: 5, codigo: "E-1", alias: null, pantalla: "liga", mensaje: "Se rompió", nota: null, contexto: {}, estado: "abierto", creado: "2026-11-10T10:00:00Z" };
const reporte = { id: 9, autor_id: "a", tipo: "estrategia", objeto_id: "o", motivo: "Reporte falso", estado: "abierto", creado: "2026-11-10T10:00:00Z", contenido: "Estrategia reportada" };
async function abrir(vista = "", filas: unknown[] = [], reportes: unknown[] = []) {
  nav.vista = vista;
  vi.mocked(get).mockImplementation(async ruta => ({ total: ruta.includes("reportes") ? 7 : 12, filas: ruta.includes("reportes") ? reportes : filas }));
  await montar(<Revisar />);
}
const segmentos = () => Array.from(contenedor.querySelectorAll(".lv-seg button"));
const botonDetalle = (texto: string) => Array.from(contenedor.querySelectorAll<HTMLButtonElement>(".pc-botones button")).find(b => b.textContent === texto) as HTMLButtonElement;
async function abrirReporte(reportes: unknown[] = [reporte]) {
  await abrir("vista=reportes", [], reportes);
  await act(async () => { (Array.from(contenedor.querySelectorAll("button.pnl-celda")).find(b => b.textContent?.includes("Estrategia reportada")) as HTMLButtonElement).click(); });
}
describe("Revisar", () => {
  it("abre errores y carga las dos cuentas", async () => {
    await abrir(); const s = segmentos(); expect(s).toHaveLength(3);
    expect(s[0].getAttribute("aria-pressed")).toBe("true"); expect(s[0].textContent).toBe("Errores (12)"); expect(s[1].textContent).toBe("Reportes (7)");
  });
  it("cambia de segmento conservando vista en URL", async () => {
    await abrir(); await act(async () => { (segmentos()[1] as HTMLButtonElement).click(); });
    expect(nav.replace).toHaveBeenCalledWith("/admin/liga/revisar?vista=reportes", { scroll: false });
  });
  it("acepta y redirige moderacion a reportes", async () => {
    await abrir("vista=moderacion"); expect(segmentos()[1].getAttribute("aria-pressed")).toBe("true");
    expect(nav.replace).toHaveBeenCalledWith("/admin/liga/revisar?vista=reportes", { scroll: false });
  });
  it("abre resueltos", async () => {
    await abrir("vista=resueltos"); expect(get).toHaveBeenCalledWith("/liga/admin/errores?estado=resuelto&cuantos=50");
    expect(segmentos()[2].getAttribute("aria-pressed")).toBe("true");
  });
  it("resuelve un error desde su hoja", async () => {
    await abrir("", [error]); vi.mocked(post).mockResolvedValue({});
    await act(async () => { (Array.from(contenedor.querySelectorAll("button.pnl-celda")).find(b => b.textContent?.includes("Se rompió")) as HTMLButtonElement).click(); });
    await act(async () => { (Array.from(contenedor.querySelectorAll(".pc-botones button")).find(b => b.textContent === "Marcar resuelto") as HTMLButtonElement).click(); });
    expect(post).toHaveBeenCalledWith("/liga/admin/errores/5/resolver");
  });
  it("descarta un reporte y la fila sale de la lista", async () => {
    const reportes = [{ ...reporte }];
    await abrirReporte(reportes);
    vi.mocked(post).mockImplementation(async ruta => { if (ruta === "/liga/moderacion/descartar") reportes.length = 0; return {}; });
    await act(async () => { botonDetalle("Descartar").click(); });
    expect(post).toHaveBeenCalledWith("/liga/moderacion/descartar", { reporte_id: 9 });
    expect(contenedor.querySelectorAll("button.pnl-celda")).toHaveLength(0);
  });
  it("deshabilita los dos botones del reporte mientras descarta", async () => {
    await abrirReporte();
    vi.mocked(post).mockReturnValue(new Promise(() => {}) as never);
    await act(async () => { botonDetalle("Descartar").click(); });
    expect(botonDetalle("Descartar").disabled).toBe(true);
    expect(botonDetalle("Ocultar").disabled).toBe(true);
  });
  it("muestra el error al descartar y conserva la fila", async () => {
    await abrirReporte();
    vi.mocked(post).mockRejectedValue(new ApiError("Ese reporte ya está cerrado.", "http", 409));
    await act(async () => { botonDetalle("Descartar").click(); });
    expect(contenedor.querySelector('[role="alert"]')?.textContent).toBe("Ese reporte ya está cerrado.");
    expect(contenedor.querySelectorAll("button.pnl-celda")).toHaveLength(1);
  });
  it("ocultar sigue llamando a su propio endpoint", async () => {
    await abrirReporte();
    vi.mocked(post).mockResolvedValue({});
    await act(async () => { botonDetalle("Ocultar").click(); });
    await act(async () => {
      (Array.from(contenedor.querySelectorAll("button")).find(b => b.textContent === "Confirmar") as HTMLButtonElement).click();
    });
    expect(post).toHaveBeenCalledWith("/liga/moderacion/ocultar", { reporte_id: 9 });
  });
});
