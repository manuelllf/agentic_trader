// @vitest-environment jsdom
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  convertirFrase,
  crearEstrategia,
  crearReceta,
  getCatalogoAmpliado,
  getMercadoAmpliado,
  guardarBorrador,
  leerBorrador,
  misEstrategias,
  previsualizarSeleccion,
  vincularBorrador,
  type Catalogo,
  type ContenidoBorrador,
  type Mercado,
  type PreviewSeleccion,
} from "@/lib/liga/api";
import { invalidar } from "@/lib/liga/cache";
import { guardarRecetaPortada, verRecetaPortada, type RecetaPortada } from "@/lib/liga/ideaPortada";
import { EditorEstrategia } from "./EditorEstrategia";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockSearch = vi.hoisted(() => ({ value: "" }));

vi.mock("@/lib/liga/api", () => ({
  actualizarEstrategia: vi.fn(),
  apuntar: vi.fn(),
  convertirFrase: vi.fn(),
  crearEstrategia: vi.fn(),
  crearReceta: vi.fn(),
  enviarIntencion: vi.fn(),
  getCatalogoAmpliado: vi.fn(),
  getMercadoAmpliado: vi.fn(),
  guardarBorrador: vi.fn(),
  leerBorrador: vi.fn(),
  misEstrategias: vi.fn(),
  previsualizarSeleccion: vi.fn(),
  vincularBorrador: vi.fn(),
}));

vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl")>();
  return {
    ...actual,
    useTranslations: () => {
      const fn = (k: string, vals?: Record<string, unknown>) =>
        vals ? `${k}:${JSON.stringify(vals)}` : k;
      fn.rich = (k: string) => k;
      return fn;
    },
    useLocale: () => "es",
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearch.value),
  usePathname: () => "/crear",
}));

vi.mock("../_sesion/SesionContext", () => ({
  useSesionRequerida: () => ({ estado: "dentro" }),
}));

vi.mock("../_ui", () => ({
  BarraPestanas: () => <nav data-testid="tabbar" />,
  CabeceraApp: ({
    titulo,
    izquierda,
    volver,
  }: {
    titulo?: string;
    izquierda?: React.ReactNode;
    volver?: { etiqueta: string; onClick: () => void };
  }) => (
    <header data-testid="cabecera">
      {volver && (
        <button type="button" className="cr-volver" aria-label={volver.etiqueta} onClick={volver.onClick}>
          {volver.etiqueta}
        </button>
      )}
      {izquierda}
      <span>{titulo}</span>
    </header>
  ),
  ErrorLiga: ({ titulo, mensaje }: { titulo: string; mensaje: string }) => (
    <div data-testid="error">{titulo}: {mensaje}</div>
  ),
}));

vi.mock("@/components/Enlace", () => ({
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>{children}</a>
  ),
}));

vi.mock("../_ui/Hoja", () => ({
  Hoja: ({ abierta, children }: { abierta: boolean; children: React.ReactNode }) => (
    abierta ? <div role="dialog">{children}</div> : null
  ),
}));

const CATALOGO: Catalogo = {
  version: 2,
  presets: { equilibrado: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 } },
  estilos: [
    {
      clave: "calidad",
      reglas: [{ clave: "barata", params: { per: 25 } }],
      pesos: { negocio: 50, precio: 20, deuda: 20, pronto: 10, pregunta: 0 },
      n_empresas: 5,
      reparto: "igual",
      max_por_sector: 2,
    },
  ],
  sectores: { Technology: "Tecnología", Healthcare: "Salud" },
  reglas: [
    {
      clave: "rentables",
      titulo: "Muy rentables",
      grupo: "rentabilidad",
      forma: "numero",
      ofrecida: true,
      parametros: [{ nombre: "roe_pct", etiqueta: "ROE", tipo: "numero", defecto: 15, minimo: 0, maximo: 100, paso: 1 }],
    },
    {
      clave: "deuda",
      titulo: "Poca deuda",
      grupo: "deuda",
      forma: "numero",
      ofrecida: true,
      parametros: [{ nombre: "anios", etiqueta: "Años", tipo: "numero", defecto: 2, minimo: 0, maximo: 10, paso: 1 }],
    },
    {
      clave: "barata",
      titulo: "Que no esté cara",
      grupo: "precio",
      forma: "numero",
      ofrecida: true,
      parametros: [{ nombre: "per", etiqueta: "PER", tipo: "numero", defecto: 25, minimo: 5, maximo: 100, paso: 1 }],
    },
  ],
  pesos: {
    claves: ["negocio", "precio", "deuda", "pronto", "pregunta"],
    etiquetas: { negocio: "Negocio", precio: "Precio", deuda: "Deuda", pronto: "Pronto", pregunta: "Pregunta" },
    maximo: 50,
    paso: 5,
  },
  n_empresas: [3, 5, 7, 10],
  repartos: ["igual", "nota"],
  max_por_sector: 10,
  max_excluidas: 50,
};

const MERCADO: Mercado = {
  foto_id: 1,
  notas_del: "2026-12-30",
  n: 5000,
  estilos: { calidad: { pasan: 120, entran: 5 } },
};

const PREVIA: PreviewSeleccion = {
  estado: "disponible",
  cumplen_reglas: 42,
  empresas: [],
  elegidas: [],
  saltadas: [],
  caja_pct: 0,
  perfil: {},
  muro: { pasa: [], falla: [] },
} as unknown as PreviewSeleccion;

const RECETA_PORTADA: RecetaPortada = {
  idea: "Empresas rentables y con poca deuda",
  reglas: [
    { clave: "rentables", params: { roe_pct: 15 } },
    { clave: "deuda", params: { anios: 2 } },
  ],
  pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 },
  n_empresas: 7,
  reparto: "igual",
  max_por_sector: 2,
  resumen: { reglas: 2, empresas: 7 },
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  mockSearch.value = "";
  invalidar("catalogo-ampliado");
  invalidar("mercado-ampliado");
  invalidar("mis-estrategias");
  vi.mocked(getCatalogoAmpliado).mockResolvedValue(CATALOGO);
  vi.mocked(getMercadoAmpliado).mockResolvedValue(MERCADO);
  vi.mocked(leerBorrador).mockResolvedValue(null);
  vi.mocked(misEstrategias).mockResolvedValue([]);
  vi.mocked(previsualizarSeleccion).mockResolvedValue(PREVIA);
  vi.mocked(guardarBorrador).mockResolvedValue({ revision: 1 } as never);
  vi.mocked(crearEstrategia).mockResolvedValue({ id: "est-1" } as never);
  vi.mocked(vincularBorrador).mockResolvedValue({ ok: true } as never);
  vi.mocked(crearReceta).mockResolvedValue({ id: 1 } as never);
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function montar(strict = false) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(strict ? <StrictMode><EditorEstrategia /></StrictMode> : <EditorEstrategia />);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  return host;
}

describe("EditorEstrategia con receta guardada en la portada", () => {
  it("abre el estudio con las mismas reglas, pesos, n=7, reparto igual y max_por_sector 2 sin llamar a IA", async () => {
    guardarRecetaPortada(RECETA_PORTADA);
    mockSearch.value = "estilo=calidad"; // la receta debe ganar sobre ?estilo=
    const dom = await montar(true);

    expect(dom.querySelector(".cr-inicio")).toBeNull();
    expect(convertirFrase).not.toHaveBeenCalled();
    expect(verRecetaPortada()).toBeNull();
    expect(guardarBorrador).not.toHaveBeenCalled();

    expect(previsualizarSeleccion).toHaveBeenCalled();
    const ultimoPayload = vi.mocked(previsualizarSeleccion).mock.calls.at(-1)![0];
    expect(ultimoPayload).toEqual({
      reglas: RECETA_PORTADA.reglas,
      excluidas: [],
      pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 },
      n_empresas: 7,
      reparto: "igual",
      max_por_sector: 2,
      idea: null,
      muro: true,
    });
  });

  it("no reabre el estudio al volver atrás ni al recargar", async () => {
    guardarRecetaPortada(RECETA_PORTADA);
    const dom = await montar(false);
    expect(dom.querySelector(".cr-inicio")).toBeNull();

    const volver = dom.querySelector<HTMLButtonElement>(".cr-volver");
    expect(volver).not.toBeNull();
    await act(async () => {
      volver!.click();
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(crearReceta).toHaveBeenCalledWith("est-1", {
      reglas: RECETA_PORTADA.reglas,
      excluidas: [],
      pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 },
      n_empresas: 7,
      reparto: "igual",
      max_por_sector: 2,
      idea: RECETA_PORTADA.idea,
    });
    expect(dom.querySelector(".cr-inicio")).not.toBeNull();

    // Al recargar, la receta ya se consumió.
    act(() => root!.unmount());
    root = createRoot(dom);
    await act(async () => {
      root!.render(<EditorEstrategia />);
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(dom.querySelector(".cr-inicio")).not.toBeNull();
  });

  it("si alguna regla no existe en el catálogo abre con las válidas; si ninguna, solo rellena la idea", async () => {
    guardarRecetaPortada({
      ...RECETA_PORTADA,
      reglas: [
        { clave: "rentables", params: { roe_pct: 15 } },
        { clave: "desconocida", params: {} },
      ],
    });
    await montar(false);
    expect(previsualizarSeleccion).toHaveBeenCalled();
    const payload = vi.mocked(previsualizarSeleccion).mock.calls.at(-1)![0];
    expect(payload.reglas).toEqual([{ clave: "rentables", params: { roe_pct: 15 } }]);
    expect(convertirFrase).not.toHaveBeenCalled();

    act(() => root!.unmount());
    host?.remove();
    vi.clearAllMocks();
    vi.mocked(getCatalogoAmpliado).mockResolvedValue(CATALOGO);
    vi.mocked(getMercadoAmpliado).mockResolvedValue(MERCADO);
    vi.mocked(leerBorrador).mockResolvedValue(null);
    vi.mocked(misEstrategias).mockResolvedValue([]);
    vi.mocked(previsualizarSeleccion).mockResolvedValue(PREVIA);

    guardarRecetaPortada({
      ...RECETA_PORTADA,
      idea: "Solo idea sin reglas válidas",
      reglas: [{ clave: "desconocida", params: {} }],
    });
    const dom2 = await montar(false);
    expect(dom2.querySelector(".cr-inicio")).not.toBeNull();
    expect(dom2.querySelector<HTMLTextAreaElement>("#idea-frase")?.value).toBe("Solo idea sin reglas válidas");
    expect(convertirFrase).not.toHaveBeenCalled();
  });

  it("conserva un borrador existente en servidor sin sobrescribirlo al abrir con la receta", async () => {
    const borrador: ContenidoBorrador = {
      nombre: "Mi borrador",
      idea: "Idea previa",
      etapa: 0,
      escudo: { forma: "escudo", dibujo: "liso", color1: "#0B6E68", color2: "#0B6E68", iniciales: null },
      receta: {
        idea: "Idea previa",
        reglas: [{ clave: "barata", params: { per: 15 } }],
        excluidas: [],
        pesos: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 },
        n_empresas: 5,
        reparto: "igual",
        max_por_sector: 0,
      },
      interpretacion: [],
      visibilidad: "privada",
      declara_posiciones: null,
      cada_dia_1: "revisar",
    };
    vi.mocked(leerBorrador).mockResolvedValue({ revision: 3, contenido: borrador, actualizado: "2026-12-30T00:00:00Z" });
    guardarRecetaPortada(RECETA_PORTADA);
    const dom = await montar(false);
    expect(dom.querySelector(".cr-inicio")).toBeNull();
    expect(guardarBorrador).not.toHaveBeenCalled();
    expect(convertirFrase).not.toHaveBeenCalled();
  });
});
