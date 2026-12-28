// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IndiceDocumento } from "./IndiceDocumento";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);
    return 1;
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

it("no se muestra con menos de 3 encabezados directos e ignora el h2 de En breve", () => {
  act(() => {
    root.render(
      <div className="pg pg-legal pg-doc">
        <h1>Cookies</h1>
        <IndiceDocumento etiqueta="En esta página" />
        <section className="legal-resumen">
          <h2>En breve</h2>
        </section>
        <h2>Qué guardamos</h2>
        <h2>Si esto cambia</h2>
      </div>
    );
  });
  expect(container.querySelector("nav.pg-indice")).toBeNull();
});

it("crea enlaces desde los h2, conserva los id existentes y marca el apartado activo", () => {
  // jsdom no calcula la maquetación: cada encabezado declara en data-top dónde estaría.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { top: Number(this.dataset.top ?? 0) } as DOMRect;
  });
  act(() => {
    root.render(
      <div className="pg pg-legal pg-doc">
        <h1>Privacidad</h1>
        <IndiceDocumento etiqueta="En esta página" />
        <section className="legal-resumen">
          <h2>En breve</h2>
        </section>
        <h2 data-top="40">Responsable</h2>
        <h2 data-top="500">Qué datos tratamos</h2>
        <h2 id="derechos" data-top="900">Tus derechos</h2>
      </div>
    );
  });
  const nav = container.querySelector("nav.pg-indice.pg-doc-indice");
  expect(nav).not.toBeNull();
  expect(nav?.getAttribute("aria-label")).toBe("En esta página");
  const enlaces = Array.from(nav!.querySelectorAll("a"));
  expect(enlaces).toHaveLength(3);
  expect(enlaces.map((a) => a.getAttribute("href"))).toEqual([
    "#responsable",
    "#que-datos-tratamos",
    "#derechos",
  ]);
  expect(container.querySelectorAll(".pg-doc > h2")[2].id).toBe("derechos");
  expect(enlaces[0].getAttribute("aria-current")).toBe("location");

  act(() => {
    enlaces[2].click();
  });
  expect(enlaces[2].getAttribute("aria-current")).toBe("location");
  expect(enlaces[0].getAttribute("aria-current")).toBeNull();
});

it("desplaza al encabezado cuando el hash inicial coincide con un id generado en cliente", () => {
  const scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  window.history.replaceState(null, "", "#un-ejemplo");
  try {
    act(() => {
      root.render(
        <div className="pg pg-doc">
          <h1>Cómo funciona</h1>
          <IndiceDocumento etiqueta="En esta página" />
          <h2>Qué automatiza</h2>
          <h2>Un ejemplo</h2>
          <h2>Qué lo mantiene justo</h2>
        </div>
      );
    });
    const objetivo = container.querySelector("#un-ejemplo");
    expect(objetivo).not.toBeNull();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.instances[0]).toBe(objetivo);
  } finally {
    window.history.replaceState(null, "", "/");
  }
});
