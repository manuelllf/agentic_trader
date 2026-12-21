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
const nombreEstilo = "Calidad a precio razonable";
const elegidas = Array.from({ length: 6 }, (_, i) => ({ nombre: `Empresa real ${i + 1}`, nota: 90 - i }));

async function pintar(datos: Parameters<typeof Criba>[0]["datos"]) {
  const caja = document.createElement("div");
  document.body.append(caja);
  await act(async () => {
    createRoot(caja).render(
      <NextIntlClientProvider locale="es" messages={mensajes}>
        <Criba estilo={ESTILOS[0]} datos={datos} idioma="es" nombreEstilo={nombreEstilo} />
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

  it("cada elegida muestra su nombre, su nota y una justificación con la fecha del escaneo", async () => {
    const caja = await pintar({ total: 5692, pasan: 412, fecha: "2026-11-30", elegidas });
    expect(caja.querySelector(".criba-fecha")?.textContent).toBe("Escaneo del 30 de noviembre");
    const filas = [...caja.querySelectorAll(".cinco li")];
    expect(filas[0].textContent).toContain("Empresa real 1");
    expect(filas[0].textContent).toContain("Nota 90,0");
    const justificaciones = filas.map((li) => li.querySelector(".criba-just")?.textContent);
    expect(justificaciones).toHaveLength(5);
    expect(justificaciones[0]).toBe("Nota 90,0 en el escaneo del 30 de noviembre: supera las reglas de Calidad a precio razonable.");
  });

  it("con datos reales, las opciones que no caben quedan deshabilitadas y no cambian nada", async () => {
    const caja = await pintar({ total: 5692, pasan: 412, fecha: null, elegidas });
    expect(botonN(caja, 10).getAttribute("aria-disabled")).toBe("true");
    await act(async () => { botonN(caja, 10).click(); });
    expect(caja.querySelectorAll(".cinco li")).toHaveLength(5);
  });

  it("sin fecha en los datos no muestra la frescura ni inventa una fecha en la justificación", async () => {
    const caja = await pintar({ total: 5692, pasan: 412, fecha: null, elegidas });
    expect(caja.querySelector(".criba-fecha")).toBeNull();
    expect(caja.querySelector(".criba-just")?.textContent).toBe("Nota 90,0: supera las reglas de Calidad a precio razonable.");
  });

  it("sin datos reales muestra un aviso honesto sin cifras ni selector", async () => {
    const caja = await pintar(null);
    const seccion = caja.querySelector(".criba-seccion")!;
    expect(seccion.textContent).toContain(estrategias.estr_criba_sin_datos_titulo);
    expect(seccion.textContent).toContain(estrategias.estr_criba_sin_datos_texto);
    expect(seccion.textContent).not.toMatch(/\d/);
    expect(seccion.querySelector(".criba-n")).toBeNull();
    expect(seccion.querySelector(".cinco")).toBeNull();
    expect(seccion.querySelector(".etiqueta-ej")).toBeNull();
  });
});
