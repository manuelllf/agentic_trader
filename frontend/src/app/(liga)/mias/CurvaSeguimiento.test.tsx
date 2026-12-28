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
          serie={{
            c: ["0", "1", "2"], s: ["0", "0.5", "1"], e: ["0", "0.2", "1.5"], excluidas: [], t: [],
            d: ["2026-12-15", "2026-12-16", "2026-12-17"], inicio: "2026-12-15",
          }}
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
    expect(lectura.textContent).toContain("diciembre");
  });

  it("D2 con el teclado se mueve por la curva y se lee la fecha", () => {
    act(() => {
      raiz.render(
        <CurvaSeguimiento
          serie={{
            c: ["0", "1", "2"], s: ["0", "0.5", "1"], e: [], excluidas: [], t: [],
            d: ["2026-12-15", "2026-12-16", "2026-12-17"], inicio: "2026-12-15",
          }}
          etiquetaEstrategia={null}
        />,
      );
    });
    const grafico = caja.querySelector(".mi-curva-svg") as HTMLElement;
    expect(grafico.getAttribute("role")).toBe("slider");
    act(() => {
      grafico.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    const lectura = caja.querySelector(".sg-lectura")!;
    expect(lectura.textContent).toContain("+1,0");
    expect(lectura.textContent).toContain("16 de diciembre");
    expect(grafico.getAttribute("aria-valuenow")).toBe("1");
  });

  it("Dcontroles el foco ya lee el último punto con fecha y valores; Escape y blur limpian", () => {
    act(() => {
      raiz.render(
        <CurvaSeguimiento
          serie={{
            c: ["0", "1", "2"], s: ["0", "0.5", "1"], e: [], excluidas: [], t: [],
            d: ["2026-12-15", "2026-12-16", "2026-12-17"], inicio: "2026-12-15",
          }}
          etiquetaEstrategia={null}
        />,
      );
    });
    const grafico = caja.querySelector(".mi-curva-svg") as HTMLElement;
    const lectura = caja.querySelector(".sg-lectura")!;
    // La región viva vive fuera del slider.
    expect(grafico.contains(lectura)).toBe(false);
    expect(lectura.getAttribute("role")).toBe("status");
    // Sin foco ni cursor, valuetext ya describe el último punto.
    expect(grafico.getAttribute("aria-valuetext")).toContain("17 de diciembre");
    expect(grafico.getAttribute("aria-valuetext")).toContain("+2,0");
    act(() => {
      grafico.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(lectura.textContent).toContain("+2,0");
    act(() => {
      grafico.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(lectura.textContent).not.toContain("+2,0");
    act(() => {
      grafico.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(lectura.textContent).toContain("+1,0");
    act(() => {
      grafico.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(lectura.textContent).not.toContain("+1,0");
    act(() => {
      grafico.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }));
    });
    expect(lectura.textContent).toContain("+2,0");
  });

  it("w1 la línea de la estrategia empieza en su primer valor real, no en cero", () => {
    act(() => {
      raiz.render(
        <CurvaSeguimiento
          serie={{
            c: ["0", "1", "2"], s: ["0", "0.5", "1"], e: ["", "2", "5"], excluidas: [], t: [],
            d: ["2026-12-15", "2026-12-16", "2026-12-17"], inicio: "2026-12-15",
          }}
          etiquetaEstrategia="Calidad y baja de deuda"
        />,
      );
    });
    const trazos = [...caja.querySelectorAll(".mi-curva-svg path[d^=\"M\"]")]
      .map((p) => p.getAttribute("d") ?? "");
    // La estrategia tiene su primer valor en el segundo punto (x=160): su trazo nace ahi.
    expect(trazos.filter((d) => d.startsWith("M160.0")).length).toBe(1);
  });

  it("sin dato del S&P 500 no baja su línea a cero ni lo lee como 0,0 %", () => {
    act(() => {
      raiz.render(
        <CurvaSeguimiento etiquetaEstrategia={null}
          serie={{
            c: ["0", "4", "5"], s: ["0", "", ""], e: [], excluidas: [], t: [],
            d: ["2026-12-15", "2026-12-16", "2026-12-17"], inicio: "2026-12-15",
          }}
        />,
      );
    });
    const grafico = caja.querySelector(".mi-curva-svg") as HTMLElement;
    act(() => { grafico.focus(); });
    const lectura = caja.querySelector(".sg-lectura")!.textContent ?? "";
    expect(lectura).toContain("+5,0");
    expect(lectura).not.toContain("S&P 500");
  });

  it("la gráfica no repite cifras sueltas y la serie plana no inventa un rango", () => {
    act(() => {
      raiz.render(
        <CurvaSeguimiento
          serie={{
            c: ["3", "3", "3"], s: ["3", "3", "3"], e: ["3", "3", "3"], excluidas: [], t: [],
            d: ["2026-12-15", "2026-12-16", "2026-12-17"], inicio: "2026-12-15",
          }}
          etiquetaEstrategia="Estrategia"
        />,
      );
    });
    expect(caja.querySelectorAll(".sg-chip")).toHaveLength(0);
    expect(caja.textContent).not.toContain("4,0");
    expect(caja.textContent).not.toContain("2,0");
  });

  it("D5 sin puntos dice desde cuándo cuenta la primera sesión", () => {
    act(() => {
      raiz.render(
        <CurvaSeguimiento
          serie={{ c: [], s: [], e: [], excluidas: [], t: [], d: [], inicio: "2026-12-28" }}
          etiquetaEstrategia={null}
        />,
      );
    });
    expect(caja.textContent).toContain("Tu primera sesión cuenta desde el");
    expect(caja.textContent).toContain("28 de diciembre");
  });

  it("en modo 1D muestra horas en eje y burbuja e informa del punto activo", () => {
    const onPunto = vi.fn();
    act(() => {
      raiz.render(
        <CurvaSeguimiento
          esDia
          onPuntoActivo={onPunto}
          serie={{
            c: ["0", "1.2", "2.5"],
            s: ["0", "0.4", "0.9"],
            e: [],
            excluidas: [],
            d: ["2026-12-24", "2026-12-24", "2026-12-24"],
            t: ["09:30", "15:35", "16:00"],
            inicio: "2026-12-24",
          }}
          etiquetaEstrategia={null}
        />,
      );
    });
    const eje = caja.querySelector(".sg-fechas")!;
    expect(eje.textContent).toBe("09:3016:00");
    const grafico = caja.querySelector(".mi-curva-svg") as HTMLElement;
    grafico.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 320, bottom: 176, width: 320, height: 176, x: 0, y: 0, toJSON: () => ({}),
    }) as DOMRect;
    act(() => {
      grafico.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 160 }));
    });
    expect(caja.querySelector(".sg-lectura-fecha")?.textContent).toBe("15:35");
    expect(onPunto).toHaveBeenCalledWith({ c: 1.2, fecha: "2026-12-24", hora: "15:35" });
    act(() => {
      grafico.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    });
    expect(onPunto).toHaveBeenLastCalledWith(null);
  });

  it("en modo 1D dibuja S&P 500 discontinua si hay estrategia enlazada y continua si no", () => {
    const serieDia = {
      c: ["0", "1.2", "2.5"],
      s: ["0", "0.4", "0.9"],
      e: [],
      excluidas: [],
      d: ["2026-12-24", "2026-12-24", "2026-12-24"],
      t: ["09:30", "15:35", "16:00"],
      inicio: "2026-12-24",
    };
    act(() => {
      raiz.render(
        <CurvaSeguimiento esDia conEstrategia serie={serieDia} etiquetaEstrategia={null} />,
      );
    });
    expect(caja.querySelector("path.sg-linea.indice")).toBeTruthy();
    expect(caja.querySelector("path.sg-linea.ref")).toBeNull();

    act(() => {
      raiz.render(
        <CurvaSeguimiento esDia conEstrategia={false} serie={serieDia} etiquetaEstrategia={null} />,
      );
    });
    expect(caja.querySelector("path.sg-linea.indice")).toBeNull();
    expect(caja.querySelector("path.sg-linea.ref")).toBeTruthy();
  });
});
