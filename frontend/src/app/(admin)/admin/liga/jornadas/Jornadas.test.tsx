// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "@vennett/textos/messages/es/admin.json";
import common from "@vennett/textos/messages/es/common.json";
import panel from "@vennett/textos/messages/es/panelLiga.json";
import { get, post } from "@/lib/api";
import JornadasAdmin from "./page";

const mensajes = { ...admin, ...common, ...panel };
vi.mock("@/lib/api", () => ({ get: vi.fn(), post: vi.fn(), probarResumenLiga: vi.fn(), ApiError: class extends Error {} }));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let raiz: Root;
let vista: HTMLDivElement;
const jornada = { id: 1, numero: 2, dia_inicio: "2026-10-16", dia_fin: "2026-11-16", estado: "formada", inscripciones: 21, siguiente: "cerrar", dias_bolsa: { hechos: 4, total: 22 } };
let j: Record<string, unknown>;
beforeEach(() => {
  j = { ...jornada };
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { if (raiz) act(() => raiz.unmount()); vista?.remove(); vi.resetAllMocks(); });
async function pintar(extra: Record<string, unknown> = {}) {
  vi.mocked(get).mockResolvedValue({ diario_activo: true, temporadas: [{ id: 1, nombre: "Temporada 1", cuenta: true, n_jornadas: 12, jornadas: [j] }], ultimo_intento: { foto: null }, ...extra });
  vista = document.createElement("div"); document.body.append(vista); raiz = createRoot(vista);
  await act(async () => { raiz.render(<NextIntlClientProvider locale="es" messages={mensajes}><JornadasAdmin /></NextIntlClientProvider>); });
}
const boton = (texto: string, dentro: ParentNode = vista) => Array.from(dentro.querySelectorAll("button")).find(b => b.textContent === texto);
const celda = (texto: string) => Array.from(vista.querySelectorAll("button.pnl-celda")).find(b => b.textContent?.includes(texto)) as HTMLButtonElement | undefined;
const hoja = () => vista.querySelector("dialog.hoja-liga")!;
async function abrir(datos: Record<string, unknown>, paso: string) {
  vi.mocked(post).mockResolvedValue(datos); await pintar();
  await act(async () => { celda(paso)!.click(); });
}
describe("Jornadas", () => {
  it("enseña el último cierre del catálogo de activos y cuántos tickers están al día, y nada si falta el dato", async () => {
    await pintar({ ultimo_cierre_catalogo: "2026-12-14", tickers_catalogo_al_dia: 101 });
    expect(vista.textContent).toContain("Catálogo de activos: último cierre");
    expect(vista.textContent).toContain("101 tickers al día");
    act(() => raiz.unmount()); vista.remove();
    await pintar({ ultimo_cierre_catalogo: null });
    expect(vista.textContent).not.toContain("Catálogo de activos");
  });
  it("muestra el progreso bursátil y no ofrece descargar copia", async () => {
    await pintar(); expect(vista.textContent).toContain("Jornada 2 de 12"); expect(vista.textContent).toContain("Día 4 de 22");
    expect(vista.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("18");
    expect(Array.from(vista.querySelectorAll("button")).some(b => b.textContent?.includes("Descargar copia"))).toBe(false);
  });
  it("traduce la foto sin mostrar JSON", async () => {
    j = { ...j, estado: "programada", siguiente: "foto", dias_bolsa: null };
    await abrir({ foto_id: 3, scan_run_id: 12, empresas: 42, con_notas: 40, plan_b: false, avisos: [], actual: { foto_id: 1 } }, "Designar la foto");
    const previa = hoja();
    expect(previa.textContent).toContain("Empresas en la foto"); expect(previa.textContent).toContain("42");
    expect(previa.textContent).not.toContain("{"); expect(previa.textContent).not.toContain('"foto_id"');
  });
  it("exige aceptar los cierres faltantes y envía la aceptación", async () => {
    await abrir({ listo: true, filas: [{ nombre: "Ana" }], faltan_cierres: ["ABC"] }, "Cerrar la jornada");
    expect(boton("Ejecutar", hoja())?.disabled).toBe(true);
    await act(async () => { (hoja().querySelector('[role="switch"]') as HTMLButtonElement).click(); });
    expect(boton("Ejecutar", hoja())?.disabled).toBe(false);
    await act(async () => { boton("Ejecutar", hoja())!.click(); });
    expect(post).toHaveBeenLastCalledWith("/liga/admin/procesos/cerrar/ejecutar", { jornada_id: 1, aceptar_sin_cierre: true }, 90000);
    expect(hoja().textContent).toContain("Hecho");
  });
  it("muestra los motivos y desactiva Ejecutar si no está listo", async () => {
    await abrir({ listo: false, motivos: ["Aún no ha terminado la jornada."] }, "Cerrar la jornada");
    expect(hoja().textContent).toContain("Todavía no"); expect(hoja().textContent).toContain("Aún no ha terminado la jornada.");
    expect(boton("Ejecutar", hoja())?.disabled).toBe(true);
  });
  it("el cargador de precios pide su vista previa y lanza la carga en segundo plano", async () => {
    vi.mocked(get).mockImplementation(async (ruta: string) => {
      if (ruta.includes("precios/estado")) return { en_marcha: false } as never;
      if (ruta.includes("precios/vista-previa")) return {
        tickers: 5700, ya_cargados: 10, pendientes: 5690, filas_guardadas: 100,
        filas_estimadas: 7000000, desde: "2021-12-28", esperada: "2026-12-24",
      } as never;
      if (ruta.includes("diario/estado")) return {} as never;
      return { diario_activo: true, temporadas: [{ id: 1, nombre: "Temporada 1", cuenta: true, n_jornadas: 12, jornadas: [j] }], ultimo_intento: { foto: null } } as never;
    });
    vi.mocked(post).mockResolvedValue({ en_marcha: true, tanda: 1, tandas: 114 } as never);
    vista = document.createElement("div"); document.body.append(vista); raiz = createRoot(vista);
    await act(async () => { raiz.render(<NextIntlClientProvider locale="es" messages={mensajes}><JornadasAdmin /></NextIntlClientProvider>); });
    await act(async () => { celda("Precios de todas las empresas")!.click(); });
    const previa = hoja();
    expect(previa.textContent).toContain("Ya cargadas");
    expect(previa.textContent).toContain("5690");
    await act(async () => { boton("Ejecutar", previa)!.click(); });
    expect(post).toHaveBeenLastCalledWith("/liga/admin/procesos/precios/ejecutar", {}, 90000);
  });
  it("lista el último intento de cada proceso y el cierre diario", async () => {
    await pintar({ ultimo_intento: { foto: null, cerrar: { cuando: "2026-11-13T17:42:00Z", ok: false, objeto: null, detalle: null } } });
    expect(vista.textContent).toContain("Cerrar jornada"); expect(vista.textContent).toContain("nunca"); expect(vista.textContent).toContain("falló");
    await act(async () => { (vista.querySelector('[role="switch"]') as HTMLButtonElement).click(); });
    expect(post).toHaveBeenLastCalledWith("/liga/admin/procesos/diario/interruptor", { activo: false });
  });
});
