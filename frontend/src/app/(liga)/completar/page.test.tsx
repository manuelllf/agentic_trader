// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ liberar: (() => {}) as (url: string) => void }));
vi.mock("next-intl", async (original) => {
  const t = Object.assign((k: string) => k, { rich: (k: string) => k });
  return { ...(await original<typeof import("next-intl")>()), useTranslations: () => t, useLocale: () => "es" };
});
vi.mock("@/components/Enlace", () => ({ default: (p: ComponentProps<"a">) => createElement("a", p) }));
vi.mock("../_ui/MarcoAcceso", () => ({ MarcoAcceso: (p: { children: React.ReactNode }) => p.children }));
vi.mock("../_ui", () => ({
  Boton: ({ type, disabled, children }: ComponentProps<"button">) => createElement("button", { type, disabled }, children),
}));
vi.mock("@/lib/navegador", () => ({ useBusquedaUrl: () => "?next=%2Fmias" }));
vi.mock("@/lib/liga/supabase", () => ({
  codificarDestino: (d: string) => d, destinoSeguro: (d: string) => d,
  sesionCaducada: vi.fn(), tokenSesion: async () => ({ uid: "u1", token: "local", aal: "aal1" }),
}));
vi.mock("@/lib/liga/avisos", () => ({
  destinoConAvisos: () => new Promise<string>((r) => { estado.liberar = r; }),
}));
vi.mock("../_sesion/SesionContext", async () => {
  const { useCacheLectura } = await import("@/lib/liga/cache");
  return { useSesionRequerida: () => ({ estado: "dentro", yo: useCacheLectura("yo") ?? null }) };
});

import {
  CLAVE_CALIENTE, estaVencida, fijar, fijarSesionCaliente, guardarCalienteAhora, invalidar, leerFresco,
  restaurarCalientePrivado,
} from "@/lib/liga/cache";
import Completar from "./page";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const cuenta = { alias: "ana", pendiente: true, edad_declarada: false };
let root: Root;
let host: HTMLDivElement;
const ir = vi.fn();

beforeEach(async () => {
  vi.stubGlobal("location", { ...window.location, assign: ir, replace: ir });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...cuenta, edad: 30, pendiente: false, edad_declarada: true }))));
  fijarSesionCaliente("u1", true);
  fijar("yo", cuenta);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Completar)));
  const edad = host.querySelector<HTMLInputElement>("input[type=number]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(edad, "30");
    edad.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector<HTMLInputElement>("input[type=checkbox]")!.click());
  await act(async () => host.querySelector<HTMLButtonElement>("button[type=submit]")!.click());
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  ir.mockClear();
  invalidar("yo");
  localStorage.removeItem(CLAVE_CALIENTE);
  vi.unstubAllGlobals();
});

it("tras aceptar, la pantalla siguiente restaura la cuenta ya sin pendiente", () => {
  guardarCalienteAhora();
  restaurarCalientePrivado("u1");
  expect(estaVencida("yo")).toBe(false);
  expect(leerFresco<typeof cuenta>("yo")?.pendiente).toBe(false);
});

it("al aceptar va una sola vez, al paso de avisos, sin dejar la pantalla vacía mientras", async () => {
  expect(ir).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
  expect(host.querySelector("input[type=number]")).not.toBeNull();
  await act(async () => estado.liberar("/avisos-alta?next=%2Fmias"));
  expect(ir.mock.calls).toEqual([["/avisos-alta?next=%2Fmias"]]);
});
