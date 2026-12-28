// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PuntosPaginador, ventanaPuntos } from "./PuntosPaginador";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let div: HTMLDivElement;
beforeEach(() => {
  div = document.createElement("div");
  document.body.appendChild(div);
  root = createRoot(div);
});
afterEach(() => {
  act(() => root.unmount());
  div.remove();
});

describe("PuntosPaginador", () => {
  it("no pinta nada cuando solo hay una página", () => {
    act(() => {
      root.render(
        <PuntosPaginador
          total={1}
          activa={0}
          etiquetaGrupo="Página 1 de 1"
          etiquetaPunto={(i) => `Ir a ${i + 1}`}
          onIr={() => {}}
        />,
      );
    });
    expect(div.firstChild).toBeNull();
  });

  it("muestra 3 puntos con la activa de 16 px y responde al clic", () => {
    const onIr = vi.fn();
    act(() => {
      root.render(
        <PuntosPaginador
          total={3}
          activa={1}
          progreso={1}
          etiquetaGrupo="Página 2 de 3"
          etiquetaPunto={(i) => `Liga ${i + 1}`}
          onIr={onIr}
        />,
      );
    });
    const botones = Array.from(div.querySelectorAll<HTMLButtonElement>(".pg-punto"));
    expect(botones).toHaveLength(3);
    expect(botones[0]!.style.width).toBe("6px");
    expect(botones[1]!.style.width).toBe("16px");
    expect(botones[1]!.getAttribute("aria-current")).toBe("page");
    expect(botones[1]!.getAttribute("aria-selected")).toBeNull();
    expect(botones.every((b) => b.getAttribute("role") === null)).toBe(true);
    expect(div.querySelector('[role="tablist"]')).toBeNull();
    expect(div.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe("Página 2 de 3");
    act(() => botones[2]!.click());
    expect(onIr).toHaveBeenCalledWith(2);
  });

  it("recorta a una ventana de 7 con extremos pequeños cuando hay más de 7 páginas", () => {
    expect(ventanaPuntos(9, 0)).toEqual({ inicio: 0, fin: 7 });
    expect(ventanaPuntos(9, 4)).toEqual({ inicio: 1, fin: 8 });
    expect(ventanaPuntos(9, 8)).toEqual({ inicio: 2, fin: 9 });
    act(() => {
      root.render(
        <PuntosPaginador
          total={9}
          activa={4}
          progreso={4}
          etiquetaGrupo="Página 5 de 9"
          etiquetaPunto={(i) => `Página ${i + 1}`}
          onIr={() => {}}
        />,
      );
    });
    const botones = Array.from(div.querySelectorAll<HTMLButtonElement>(".pg-punto"));
    expect(botones).toHaveLength(7);
    expect(botones[0]!.classList.contains("peq")).toBe(true);
    expect(botones[6]!.classList.contains("peq")).toBe(true);
    expect(botones[3]!.classList.contains("activo")).toBe(true);
  });
});
