// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePaginadorHorizontal } from "./usePaginadorHorizontal";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function montar(propsIniciales: { activo: boolean; total: number; pagina: number; onPagina: (i: number) => void }) {
  const contenedor = document.createElement("div");
  document.body.appendChild(contenedor);
  const raiz = createRoot(contenedor);
  let ultimoProgreso = 0;
  let irFn: (idx: number, suave?: boolean) => void = () => {};
  let scrollFn: () => void = () => {};

  function Prueba({ activo, total, pagina, onPagina }: typeof propsIniciales) {
    const { paginadorRef, progreso, irAPagina, alScroll } = usePaginadorHorizontal({
      activo, total, pagina, onPagina,
    });
    ultimoProgreso = progreso;
    irFn = irAPagina;
    scrollFn = alScroll;
    return <div ref={paginadorRef} className="pag" onScroll={alScroll} />;
  }

  act(() => { raiz.render(<Prueba {...propsIniciales} />); });
  const el = contenedor.querySelector<HTMLDivElement>(".pag")!;
  Object.defineProperty(el, "clientWidth", { value: 346, configurable: true });
  el.scrollTo = vi.fn();

  return {
    el,
    raiz,
    getProgreso: () => ultimoProgreso,
    ir: (i: number, suave?: boolean) => irFn(i, suave),
    emitScroll: (left: number) => {
      Object.defineProperty(el, "scrollLeft", { value: left, configurable: true });
      act(() => { scrollFn(); });
    },
    actualizar: (sig: typeof propsIniciales) => act(() => { raiz.render(<Prueba {...sig} />); }),
  };
}

afterEach(() => { document.body.innerHTML = ""; });

describe("usePaginadorHorizontal", () => {
  it("durante scroll suave de irAPagina no emite paginas intermedias y el toque devuelve control", () => {
    const onPagina = vi.fn();
    const h = montar({ activo: true, total: 3, pagina: 0, onPagina });
    act(() => { h.ir(2, true); });
    expect(onPagina).toHaveBeenCalledTimes(1);
    expect(onPagina).toHaveBeenCalledWith(2);

    // Eventos intermedios del scroll suave no deben retroceder pagina ni URL.
    h.emitScroll(100);
    h.emitScroll(350);
    expect(onPagina).toHaveBeenCalledTimes(1);

    // Si el dedo toca durante la animacion, el paginador devuelve el control de inmediato.
    act(() => { h.el.dispatchEvent(new Event("touchstart", { bubbles: true })); });
    h.emitScroll(346);
    expect(onPagina).toHaveBeenCalledTimes(2);
    expect(onPagina).toHaveBeenLastCalledWith(1);
    act(() => { h.raiz.unmount(); });
  });

  it("sincroniza progreso con pagina inicial al abrir de forma asincrona en la pagina 2", () => {
    const onPagina = vi.fn();
    const h = montar({ activo: false, total: 1, pagina: 0, onPagina });
    expect(h.getProgreso()).toBe(0);
    h.actualizar({ activo: true, total: 3, pagina: 1, onPagina });
    expect(h.getProgreso()).toBe(1);
    act(() => { h.raiz.unmount(); });
  });

  it("arrastrar pasado el 50 % no salta hacia atras al recibir la pagina propia", () => {
    const onPagina = vi.fn();
    const h = montar({ activo: true, total: 3, pagina: 0, onPagina });
    act(() => { h.el.dispatchEvent(new Event("touchstart", { bubbles: true })); });
    h.emitScroll(Math.round(346 * 0.56));
    expect(onPagina).toHaveBeenCalledWith(1);
    expect(h.getProgreso()).toBeCloseTo(0.56, 2);

    // El padre refleja la pagina emitida por el propio arrastre: progreso no salta a 1 ni scrollLeft se toca.
    const setter = vi.fn();
    Object.defineProperty(h.el, "scrollLeft", {
      get: () => Math.round(346 * 0.56),
      set: setter,
      configurable: true,
    });
    h.actualizar({ activo: true, total: 3, pagina: 1, onPagina });
    expect(h.getProgreso()).toBeCloseTo(0.56, 2);
    expect(setter).not.toHaveBeenCalled();
    act(() => { h.raiz.unmount(); });
  });

  it("un cambio externo sincroniza scroll y progreso; si el dedo esta abajo, espera a que se levante", () => {
    const onPagina = vi.fn();
    const h = montar({ activo: true, total: 3, pagina: 1, onPagina });
    const escrito: number[] = [];
    Object.defineProperty(h.el, "scrollLeft", {
      get: () => 346,
      set: (v: number) => { escrito.push(v); },
      configurable: true,
    });
    // Cambio externo sin dedo: recoloca y sincroniza progreso enseguida.
    h.actualizar({ activo: true, total: 3, pagina: 0, onPagina });
    expect(h.getProgreso()).toBe(0);
    expect(escrito).toEqual([0]);

    // Vuelve a 1 con el dedo apoyado: no mueve scroll hasta soltar el dedo.
    act(() => { h.el.dispatchEvent(new Event("touchstart", { bubbles: true })); });
    h.actualizar({ activo: true, total: 3, pagina: 2, onPagina });
    expect(escrito).toEqual([0]);
    act(() => { window.dispatchEvent(new Event("touchend")); });
    expect(escrito).toEqual([0, 692]);
    expect(h.getProgreso()).toBe(2);
    act(() => { h.raiz.unmount(); });
  });
});
