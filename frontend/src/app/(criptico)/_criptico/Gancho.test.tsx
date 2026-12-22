// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Detalle } from "@/lib/criptico/tipos";
import textosEs from "@vennett/textos/messages/es/criptico.json";
import textosEn from "@vennett/textos/messages/en/criptico.json";
import { traductor } from "./textos";
import Gancho from "./Gancho";

vi.mock("next/link", async () => {
  const React = await import("react");
  return { default: ({ href, children, ...resto }: { href: unknown; children?: React.ReactNode }) =>
    React.createElement("a", { href: typeof href === "string" ? href : JSON.stringify(href), ...resto }, children) };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let raiz: Root | undefined;
let host: HTMLDivElement | undefined;

const detalle: Detalle = { respuesta: "RENTA", palabra: "renta", resolucion: "TERNA revuelta = RENTA",
  concepto: "Lo que ingresas en un periodo.", ejemplo: "100 € al mes", regla_catalogo: null };

function montar(idioma: "es" | "en", det: Detalle = detalle) {
  host = document.createElement("div");
  document.body.append(host);
  raiz = createRoot(host);
  const textos = idioma === "es" ? textosEs : textosEn;
  act(() => raiz!.render(
    <NextIntlClientProvider locale={idioma} messages={{}}>
      <Gancho detalle={det} t={traductor(idioma, textos)} />
    </NextIntlClientProvider>));
  return host;
}

afterEach(() => {
  if (raiz) act(() => raiz!.unmount());
  host?.remove(); raiz = undefined; host = undefined;
});

describe("Gancho", () => {
  it("en inglés lleva el botón a /en/sign-up con el texto nuevo", () => {
    const nodo = montar("en");
    const enlace = nodo.querySelector("a");
    expect(enlace?.getAttribute("href")).toBe("/en/sign-up");
    expect(enlace?.textContent).toBe("Test my idea");
    expect(nodo.querySelector("h2")?.textContent).toBe("Does your idea beat the S&P 500?");
    expect(nodo.querySelector("p")?.textContent)
      .toBe("Write your investing idea and measure it every week with real companies. Free, no real money.");
  });

  it("en español mantiene /registrar con el texto nuevo", () => {
    const nodo = montar("es");
    const enlace = nodo.querySelector("a");
    expect(enlace?.getAttribute("href")).toBe("/registrar");
    expect(enlace?.textContent).toBe("Probar mi idea");
    expect(nodo.querySelector("h2")?.textContent).toBe("¿Tu idea le gana al S&P 500?");
    expect(nodo.querySelector("p")?.textContent)
      .toBe("Escribe tu idea de inversión y mídela cada semana con empresas reales. Gratis y sin dinero real.");
  });

  it("con regla_catalogo conserva título y texto de la regla y localiza el enlace en inglés", () => {
    const nodo = montar("en", { ...detalle, regla_catalogo: "comprar caídas" });
    const enlace = nodo.querySelector("a");
    expect(enlace?.getAttribute("href")).toBe("/en/sign-up");
    expect(nodo.querySelector("h2")?.textContent).toBe("Turn the idea into a strategy");
    expect(nodo.textContent).toContain("comprar caídas");
  });
});
