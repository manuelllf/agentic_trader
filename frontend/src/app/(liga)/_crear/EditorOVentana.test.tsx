// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Ventana } from "@/lib/liga/api";
import { EditorOVentana } from "./EditorOVentana";

const mockVentana = vi.hoisted(() => ({ datos: undefined as Ventana[] | undefined }));

vi.mock("next-intl", async (importOriginal) => {
  const real = await importOriginal<typeof import("next-intl")>();
  return { ...real, useTranslations: () => (k: string) => k };
});
vi.mock("../_sesion/SesionContext", () => ({ useSesionRequerida: () => ({ estado: "dentro" }) }));
vi.mock("./EsqueletoEdicion", () => ({ EsqueletoEdicion: () => <div data-testid="esqueleto-edicion" /> }));
vi.mock("@/lib/liga/cache", () => ({
  useCacheLectura: () => undefined,
  useCache: (clave: string | null) => {
    if (clave === "ventana") return { datos: mockVentana.datos, refrescar: vi.fn() };
    if (clave?.startsWith("estrategia:")) return { datos: { id: "e1", nombre: "Calidad" }, refrescar: vi.fn() };
    return { datos: undefined, refrescar: vi.fn() };
  },
}));
vi.mock("./EditorEstrategia", () => ({
  EditorEstrategia: ({ antes }: { antes?: ReactNode }) => (
    <div data-testid="editor">{antes}</div>
  ),
}));
vi.mock("../_ui", () => ({
  BarraPestanas: () => null,
  CabeceraApp: ({ titulo }: { titulo: string }) => <h1>{titulo}</h1>,
  ProximaCartera: () => <div data-testid="proxima" />,
  VentanaCambios: () => <div data-testid="ventana" />,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let contenedor: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  contenedor?.remove();
  root = null;
  contenedor = null;
});

function montar(fase: Ventana["fase"], conProxima = false) {
  mockVentana.datos = [{
    estrategia_id: "e1",
    fase,
    jornada_id: 10,
    cierra: "2027-01-04T14:00:00Z",
    cartera: [],
    quitadas: [],
    quitadas_formacion: [],
    proxima: conProxima ? [{ ticker: "AAPL", nombre: "Apple", sector: "Tecnología", peso: 100 }] : null,
  }];
  contenedor = document.createElement("div");
  document.body.append(contenedor);
  root = createRoot(contenedor);
  act(() => {
    root!.render(<EditorOVentana estrategiaId="e1" />);
  });
  return contenedor;
}

describe("EditorOVentana", () => {
  it("durante la ventana de cambios enseña a la vez la ventana y el editor completo", () => {
    const dom = montar("cambios");
    expect(dom.querySelector('[data-testid="editor"]')).not.toBeNull();
    expect(dom.querySelector('[data-testid="ventana"]')).not.toBeNull();
  });

  it("mientras se forma solo enseña el aviso de formación, sin editor", () => {
    const dom = montar("formando");
    expect(dom.querySelector('[data-testid="ventana"]')).not.toBeNull();
    expect(dom.querySelector('[data-testid="editor"]')).toBeNull();
  });

  it("fuera de la ventana enseña el editor y la próxima cartera si existe", () => {
    const dom = montar("siguiente", true);
    expect(dom.querySelector('[data-testid="editor"]')).not.toBeNull();
    expect(dom.querySelector('[data-testid="proxima"]')).not.toBeNull();
    expect(dom.querySelector('[data-testid="ventana"]')).toBeNull();
  });

  it("en espera enseña el esqueleto de editar, no el de crear", () => {
    montar("cambios");
    act(() => root!.unmount());
    mockVentana.datos = undefined;
    root = createRoot(contenedor!);
    act(() => { root!.render(<EditorOVentana estrategiaId="e1" />); });
    expect(contenedor!.querySelector('[data-testid="esqueleto-edicion"]')).not.toBeNull();
  });

  it("al volver a pedir la ventana tras un cambio, el editor sigue montado", () => {
    montar("cambios");
    const editor = contenedor!.querySelector('[data-testid="editor"]');
    mockVentana.datos = undefined;
    act(() => { root!.render(<EditorOVentana estrategiaId="e1" />); });
    expect(contenedor!.querySelector('[data-testid="editor"]')).toBe(editor);
  });
});
