// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl", async (importOriginal) => {
  const seguimiento = (await import("@vennett/textos/messages/es/seguimiento.json")).default as Record<string, string>;
  const catalogo = { ...seguimiento };
  const t = (clave: string, valores?: Record<string, string | number>) =>
    (catalogo[clave] ?? clave).replace(/\{(\w+)\}/g, (_, nombre: string) => String(valores?.[nombre] ?? `{${nombre}}`));
  return {
    ...(await importOriginal<object>()),
    useLocale: () => "es",
    useTranslations: () => t,
  };
});

import { CurvaSeguimiento } from "./CurvaMias";

let raiz: Root;
let caja: HTMLDivElement;

beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});

afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
});

describe("CurvaSeguimiento", () => {
  it("muestra guía, punto y lectura con las tres series al pasar el puntero", () => {
    act(() => {
      raiz.render(
        <CurvaSeguimiento
          serie={{ c: ["0", "1", "2"], s: ["0", "0.5", "1"], e: ["0", "0.2", "1.5"], excluidas: [] }}
          etiquetaEstrategia="Calidad y baja de deuda"
        />,
      );
    });
    const grafico = caja.querySelector(".mi-curva-svg") as HTMLElement;
    grafico.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 320, bottom: 180, width: 320, height: 180, x: 0, y: 0, toJSON: () => ({}),
    }) as DOMRect;

    act(() => {
      grafico.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 160 }));
    });
    expect(grafico.classList.contains("viendo")).toBe(true);
    const lectura = caja.querySelector(".sg-lectura")!;
    expect(lectura.textContent).toContain("Tu cartera");
    expect(lectura.textContent).toContain("+1,0");
    expect(lectura.textContent).toContain("Calidad y baja de deuda");
    expect(lectura.textContent).toContain("+0,2");
    expect(lectura.textContent).toContain("S&P 500");
    expect(lectura.textContent).toContain("+0,5");
    expect((caja.querySelector(".sg-guia") as HTMLElement).style.left).toBe("50%");
    expect((caja.querySelector(".sg-punto") as HTMLElement).style.left).toBe("50%");

    act(() => {
      grafico.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 320 }));
    });
    expect(lectura.textContent).toContain("+2,0");
    expect(lectura.textContent).toContain("+1,5");
    expect(lectura.textContent).toContain("+1,0");
  });
});
