// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import mensajes from "@vennett/textos/messages/es/strategies.json";
import builder from "@vennett/textos/messages/es/builder.json";
import type { Ventana } from "@/lib/liga/api";
import { ProximaCartera } from "./VentanaCambios";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let contenedor: HTMLDivElement;

afterEach(() => {
  if (root) act(() => root.unmount());
  contenedor?.remove();
});

const ventana: Ventana = {
  estrategia_id: "estrategia", fase: "siguiente", jornada_id: 1,
  cierra: "2026-10-30T22:00:00Z", cartera: [], quitadas: [], quitadas_formacion: [],
  proxima: [
    { ticker: "AAPL", nombre: "Apple", sector: "Tecnología", peso: 50 },
    { ticker: "MSFT", nombre: "Microsoft", sector: "Tecnología", peso: 50 },
  ],
};

function montar(datos: Ventana) {
  contenedor = document.createElement("div");
  document.body.appendChild(contenedor);
  root = createRoot(contenedor);
  act(() => root.render(<NextIntlClientProvider locale="es" messages={{ ...mensajes, ...builder }}>
    <ProximaCartera ventana={datos} />
  </NextIntlClientProvider>));
}

describe("ProximaCartera", () => {
  it("muestra el título y las dos empresas de la semana que viene", () => {
    montar(ventana);
    expect(contenedor.querySelector("h2")?.textContent).toBe("Tu cartera de la semana que viene");
    expect(contenedor.textContent).toContain("Apple");
    expect(contenedor.textContent).toContain("Microsoft");
  });

  it("el cierre a medianoche de Madrid se enseña como las 23:59 del día anterior", () => {
    // 23:00 UTC del viernes 1 de enero son las 00:00 del sábado en Madrid.
    montar({ ...ventana, cierra: "2027-01-01T23:00:00Z" });
    expect(contenedor.textContent).toContain("1 de enero");
    expect(contenedor.textContent).toContain("23:59");
    expect(contenedor.textContent).not.toContain("00:00");
    expect(contenedor.textContent).not.toContain("2 de enero");
  });

  it("no muestra nada sin cartera próxima", () => {
    montar({ ...ventana, proxima: null });
    expect(contenedor.innerHTML).toBe("");
  });
});
