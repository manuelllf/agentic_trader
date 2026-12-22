// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import systemEs from "@vennett/textos/messages/es/system.json";
import systemEn from "@vennett/textos/messages/en/system.json";

const idiomaActual = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => createTranslator({
    locale: idiomaActual.valor,
    messages: idiomaActual.valor === "en" ? systemEn : systemEs,
  }),
}));
vi.mock("./(liga)/liga/ranking.css", () => ({}));
vi.mock("./(liga)/_ui/grupos.css", () => ({}));
vi.mock("./(liga)/_ui/paginas.css", () => ({}));

import NoEncontrada from "./not-found";

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

it("pinta el vacío con título, texto y enlace a la portada, sin barra de pestañas", async () => {
  idiomaActual.valor = "es";
  const elemento = await NoEncontrada();
  await act(async () => {
    root.render(<NextIntlClientProvider locale="es" messages={systemEs}>{elemento}</NextIntlClientProvider>);
  });
  expect(container.querySelector(".pg-vacio h1")?.textContent).toBe(systemEs.system_no_encontrada);
  expect(container.querySelector(".pg-vacio p")?.textContent).toBe(systemEs.system_direccion_no_existe);
  expect(container.querySelector(".pg-vacio svg.ico")).not.toBeNull();
  const volver = container.querySelector<HTMLAnchorElement>(".acciones a.cu-boton");
  expect(volver?.getAttribute("href")).toBe("/");
  expect(volver?.textContent).toBe(systemEs.system_volver_portada);
  expect(container.querySelector('a.pg-sello[aria-label="Vennett"]')?.getAttribute("href")).toBe("/");
  expect(container.querySelector("nav")).toBeNull();
  expect(container.textContent).not.toContain("404");
});

it("en un 404 en inglés los enlaces a la portada van a /en", async () => {
  idiomaActual.valor = "en";
  const elemento = await NoEncontrada();
  await act(async () => {
    root.render(<NextIntlClientProvider locale="en" messages={systemEn}>{elemento}</NextIntlClientProvider>);
  });
  expect(container.querySelector(".pg-vacio h1")?.textContent).toBe(systemEn.system_no_encontrada);
  expect(container.querySelector<HTMLAnchorElement>(".acciones a.cu-boton")?.getAttribute("href")).toBe("/en");
  expect(container.querySelector('a.pg-sello[aria-label="Vennett"]')?.getAttribute("href")).toBe("/en");
});
