// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ruta = vi.hoisted(() => ({ valor: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => ruta.valor }));

import { useEnlacesDeIdioma } from "./useEnlacesDeIdioma";

function Prueba() {
  const { es, en } = useEnlacesDeIdioma();
  return <p data-es={es} data-en={en} />;
}

let root: Root;
let contenedor: HTMLDivElement;
beforeEach(() => {
  contenedor = document.createElement("div");
  document.body.append(contenedor);
  root = createRoot(contenedor);
});
afterEach(() => {
  act(() => root.unmount());
  contenedor.remove();
  window.history.replaceState(null, "", "/");
});

const enlaces = () => {
  const p = contenedor.querySelector("p")!;
  return [p.getAttribute("data-es"), p.getAttribute("data-en")];
};

it("cambiar de idioma conserva la consulta, como el token del correo del boletín", () => {
  window.history.replaceState(null, "", "/blog/boletin/baja?token=abc%20123");
  ruta.valor = "/blog/boletin/baja";
  act(() => root.render(<Prueba />));
  expect(enlaces()).toEqual(["/blog/boletin/baja?token=abc%20123", "/en/blog/newsletter/unsubscribe?token=abc%20123"]);
});

it("sin consulta, los enlaces son solo la ruta en cada idioma", () => {
  ruta.valor = "/en/criptico/archive";
  act(() => root.render(<Prueba />));
  expect(enlaces()).toEqual(["/criptico/archivo", "/en/criptico/archive"]);
});

it("la portada pasa de / a /en", () => {
  ruta.valor = "/";
  act(() => root.render(<Prueba />));
  expect(enlaces()).toEqual(["/", "/en"]);
});
