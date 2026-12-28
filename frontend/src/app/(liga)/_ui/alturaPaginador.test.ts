// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearAlturaPaginador } from "./alturaPaginador";

const ANCHO = 390;

function paginador(paginas: number, arriba = 120) {
  document.body.innerHTML = '<main style="padding-bottom: 104px"><header class="cab"></header><div id="p"></div></main>';
  const el = document.getElementById("p")!;
  for (let i = 0; i < paginas; i += 1) el.appendChild(document.createElement("section"));
  let izquierda = 0;
  Object.defineProperty(el, "clientWidth", { value: ANCHO });
  Object.defineProperty(el, "scrollLeft", { get: () => izquierda, set: (v: number) => { izquierda = v; } });
  el.getBoundingClientRect = () => ({ top: arriba - window.scrollY }) as DOMRect;
  document.querySelector("header")!.getBoundingClientRect = () => ({ bottom: 60 }) as DOMRect;
  return el;
}
const aparte = (el: HTMLElement) => [...el.children].map((x) => x.hasAttribute("data-pagina-aparte"));
const bajar = (y: number) => Object.defineProperty(window, "scrollY", { value: y, configurable: true });

describe("alturaPaginador", () => {
  beforeEach(() => { vi.useFakeTimers(); window.scrollTo = vi.fn() as typeof window.scrollTo; bajar(0); });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

  it("solo ocupa sitio la página a la vista", () => {
    const el = paginador(3);
    crearAlturaPaginador().colocar(el, 1);
    expect(aparte(el)).toEqual([true, false, true]);
    // 844 de pantalla: 120 por encima del paginador y 104 de la barra inferior.
    expect(el.style.minHeight).toBe("calc(100svh - 224px)");
  });

  it("no cambia la altura a mitad del gesto, solo al quedarse quieto en una página", () => {
    const el = paginador(2);
    const altura = crearAlturaPaginador();
    altura.colocar(el, 0);
    el.scrollLeft = 200;
    altura.mover(el);
    vi.advanceTimersByTime(1000);
    expect(aparte(el)).toEqual([false, true]);
    el.scrollLeft = ANCHO;
    altura.mover(el);
    vi.advanceTimersByTime(100);
    expect(aparte(el)).toEqual([false, true]);
    vi.advanceTimersByTime(100);
    expect(aparte(el)).toEqual([true, false]);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("al venir de una liga larga ya bajada, se entra por el principio de la corta", () => {
    const el = paginador(2);
    const altura = crearAlturaPaginador();
    altura.colocar(el, 0);
    bajar(534);
    el.scrollLeft = 100;
    altura.mover(el);
    // Cabecera hasta 60; el paginador empieza en 120 - 534 = -414: faltan 474 para alinear la vecina.
    expect(el.style.getPropertyValue("--pagina-desfase")).toBe("474px");
    el.scrollLeft = ANCHO;
    altura.mover(el);
    vi.advanceTimersByTime(200);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 60, behavior: "instant" });
  });

  it("volver a la misma página no mueve nada, y soltar lo deja todo como estaba", () => {
    const el = paginador(2);
    const altura = crearAlturaPaginador();
    altura.colocar(el, 0);
    bajar(534);
    el.scrollLeft = 90;
    altura.mover(el);
    el.scrollLeft = 0;
    altura.mover(el);
    vi.advanceTimersByTime(200);
    expect(window.scrollTo).not.toHaveBeenCalled();
    altura.soltar();
    expect(aparte(el)).toEqual([false, false]);
    expect(el.style.minHeight).toBe("");
  });
});
