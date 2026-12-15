// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import estrategias from "@vennett/textos/messages/es/estrategias.json";
import landing from "@vennett/textos/messages/es/landing.json";
import builder from "@vennett/textos/messages/es/builder.json";
import { Criba } from "./Criba";
import { ESTILOS } from "./estilos";

const mensajes = { ...estrategias, ...landing, ...builder };
const elegidas = Array.from({ length: 6 }, (_, i) => ({ nombre: `Empresa real ${i + 1}`, nota: 90 - i }));

async function pintar(datos: Parameters<typeof Criba>[0]["datos"]) {
  const caja = document.createElement("div");
  document.body.append(caja);
  await act(async () => {
    createRoot(caja).render(
      <NextIntlClientProvider locale="es" messages={mensajes}>
        <Criba estilo={ESTILOS[0]} datos={datos} idioma="es" />
      </NextIntlClientProvider>,
    );
  });
  return caja;
}

const botonN = (caja: HTMLElement, n: number) =>
  [...caja.querySelectorAll<HTMLButtonElement>(".criba-n button")].find((b) => b.textContent === String(n))!;

describe("Criba", () => {
  it("el selector cambia cuántas empresas entran y el titular", async () => {
    const caja = await pintar({ total: 5692, pasan: 412, fecha: "2026-11-30", elegidas });
    expect(caja.querySelectorAll(".cinco li")).toHaveLength(5);
    await act(async () => { botonN(caja, 3).click(); });
    expect(caja.querySelectorAll(".cinco li")).toHaveLength(3);
    expect(caja.querySelector("h2")?.textContent).toBe("De 5.692 empresas a 3");
    expect(botonN(caja, 3).getAttribute("aria-pressed")).toBe("true");
  });

  it("con datos reales, las opciones que no caben quedan deshabilitadas y no cambian nada", async () => {
    const caja = await pintar({ total: 5692, pasan: 412, fecha: null, elegidas });
    expect(botonN(caja, 10).getAttribute("aria-disabled")).toBe("true");
    await act(async () => { botonN(caja, 10).click(); });
    expect(caja.querySelectorAll(".cinco li")).toHaveLength(5);
  });

  it("sin datos reales ofrece las cuatro opciones sobre el ejemplo etiquetado", async () => {
    const caja = await pintar(null);
    await act(async () => { botonN(caja, 10).click(); });
    expect(caja.querySelectorAll(".cinco li")).toHaveLength(10);
    expect(caja.querySelector(".etiqueta-ej")).not.toBeNull();
  });
});
