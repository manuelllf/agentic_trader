// @vitest-environment jsdom
// Liga ancha de escritorio: sin ?ficha= no hay elección automática; elegir y cerrar mueven la URL.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import commonEs from "@vennett/textos/messages/es/common.json";
import leagueEs from "@vennett/textos/messages/es/league.json";
import appLigaEs from "@vennett/textos/messages/es/appLiga.json";
import strategiesEs from "@vennett/textos/messages/es/strategies.json";
import { invalidar } from "@/lib/liga/cache";
import type { Yo } from "@/lib/liga/api";
import Liga from "./page";
import { SesionProvider } from "../_sesion/SesionContext";

const sesionFake = vi.hoisted(() => {
  let listener: ((ev: string, s: unknown) => void) | null = null;
  const control = { emitir(sesion: unknown) { listener?.("EVENTO", sesion); } };
  const cliente = {
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: { id: "u-mia", email: "mia@prueba.local" } } } }),
      onAuthStateChange: (cb: (ev: string, s: unknown) => void) => {
        listener = cb;
        return { data: { subscription: { unsubscribe: () => { listener = null; } } } };
      },
      signOut: async () => ({ error: null }),
    },
  };
  return { control, cliente };
});
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => sesionFake.cliente,
  supabase: () => sesionFake.cliente,
  tokenSesion: async () => null,
}));
vi.mock("@/i18n/Provider", () => ({
  useLanguage: () => ({
    locale: "es", changing: false, failure: false, selectLocale: vi.fn(), setAccount: vi.fn(),
  }),
}));

const nav = vi.hoisted(() => ({
  params: new URLSearchParams("vista=tabla"),
  push: vi.fn(), replace: vi.fn(), back: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: nav.back }),
  useSearchParams: () => nav.params,
  usePathname: () => "/liga",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>{children}</a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));

const api = vi.hoisted(() => ({
  getPortada: vi.fn(), getClasificacion: vi.fn(), getJornadasRecientes: vi.fn(),
  getJornadaPublica: vi.fn(), getYo: vi.fn(), getFicha: vi.fn(),
}));
vi.mock("@/lib/liga/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/api")>();
  return { ...real, ...api };
});
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const messages = { ...commonEs, ...leagueEs, ...appLigaEs, ...strategiesEs };
const YO_MIA: Yo = {
  pendiente: false, alias: "mia", plan: "gratis", puede_crear_liga: false,
  roles: ["usuario"], admin: false, aal2: false, idioma: "es",
};
const media = { escritorio: true, reducido: true };

const escudo = { forma: "circulo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: null };
function clasificacionDos() {
  const fila = (id: string, nombre: string, autor: string, posicion: number) => ({
    posicion,
    equipo: { id, nombre, casa: null, autor, escudo },
    jornadas: 1, dif_sp: 0, movimiento: null, serie: [0, 1, 2],
    acumulado: { rentabilidad: 3.7, diferencia_pp: 2.0 },
  });
  return {
    temporada: { id: 1, n_jornadas: 52 }, total: 2,
    filas: [fila("e1", "AlphaDeTodos", "otro", 1), fila("e2", "LaMia", "mia", 2)],
    mias: [], sp_temporada: 1.7, jornada_provisional: null,
  };
}
const detalleSemana = {
  jornada: { id: 7, numero: 31, sp_rentabilidad: 1.2, dia_inicio: "2026-12-21", dia_fin: "2026-12-25" },
  total: 1, en_vivo: false, hasta: "2026-12-25",
  filas: [{
    equipo: { id: "e1", nombre: "AlphaDeTodos", casa: null, autor: "otro", escudo },
    rentabilidad: 3.7, dif_sp: 2.0, serie: [0, 1.5, 3.7],
  }],
};

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  media.escritorio = true;
  media.reducido = true;
  window.matchMedia = (q: string) => ({
    matches: q.includes("prefers-reduced-motion") ? media.reducido
      : q.includes("min-width: 1024px") ? media.escritorio : false,
    media: q, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null,
  } as MediaQueryList);
  nav.params = new URLSearchParams("vista=tabla");
  nav.push.mockClear(); nav.replace.mockClear(); nav.back.mockClear();
  for (const clave of ["portada", "yo", "clasificacion:", "clasificacion:mia", "jornadas-recientes"]) invalidar(clave);
  api.getPortada.mockReset(); api.getClasificacion.mockReset();
  api.getJornadasRecientes.mockReset(); api.getJornadaPublica.mockReset(); api.getYo.mockReset();
  api.getPortada.mockResolvedValue({ temporada: { id: 1, n_jornadas: 52 }, en_juego: null, ultima_cerrada: null });
  api.getClasificacion.mockResolvedValue(clasificacionDos());
  api.getJornadasRecientes.mockResolvedValue({ jornadas: [] });
  api.getJornadaPublica.mockResolvedValue(undefined);
  api.getYo.mockResolvedValue(YO_MIA);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function pintar() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="es" messages={messages}>
        <SesionProvider>
          <Liga />
        </SesionProvider>
      </NextIntlClientProvider>,
    );
    await Promise.resolve();
  });
}
async function esperarFilas() {
  // Las filas públicas pintan antes de que la sesión sea «dentro»: se espera a las dos cosas.
  for (let i = 0; i < 16 && !(container.querySelector("[data-clave]") && api.getYo.mock.calls.length > 0); i++) {
    await act(async () => { await Promise.resolve(); });
  }
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });
}
const botonFila = (clave: string) =>
  container.querySelector<HTMLButtonElement>(`[data-clave="${clave}"] button`);
const urlsDe = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.map((c) => String(c[0]));

describe("Liga ancha sin ficha elegida", () => {
  it("al entrar sin ?ficha= no elige ninguna fila: lista ancha y sin navegación a una ficha", async () => {
    await pintar();
    await esperarFilas();
    expect(botonFila("e1")).not.toBeNull();
    expect(container.querySelector("main")?.className).toContain("lv-ancha");
    expect(container.querySelector(".lv-col-ficha")).toBeNull();
    expect(urlsDe(nav.push)).not.toContain(expect.stringContaining("ficha="));
    expect(urlsDe(nav.replace)).not.toContain(expect.stringContaining("ficha="));
    // La mini crece a la caja ancha de escritorio.
    expect(container.querySelector("[data-clave=\"e1\"] svg.lv-grafica")?.getAttribute("viewBox")).toBe("0 0 160 36");
  });

  it("la tabla ya no enseña la nota de la jornada provisional", async () => {
    api.getClasificacion.mockResolvedValue({ ...clasificacionDos(), jornada_provisional: 10, temporada: { id: 1, n_jornadas: 10 } });
    await pintar();
    await esperarFilas();
    expect(botonFila("e1")).not.toBeNull();
    expect(container.textContent).not.toContain("sigue en curso: los puestos son provisionales");
    expect(container.querySelector(".lv-nota")).toBeNull();
  });

  it("elegir una fila empuja ?ficha= y la columna de la ficha aparece", async () => {
    await pintar();
    await esperarFilas();
    await act(async () => { botonFila("e1")?.click(); });
    expect(urlsDe(nav.push)).toEqual([expect.stringContaining("ficha=e1")]);
  });

  it("con ?ficha= la lista es compacta y la recarga no navega", async () => {
    nav.params = new URLSearchParams("vista=tabla&ficha=e1");
    await pintar();
    await esperarFilas();
    expect(container.querySelector(".lv-col-ficha")).not.toBeNull();
    expect(container.querySelector("main")?.className).not.toContain("lv-ancha");
    expect(urlsDe(nav.push)).toEqual([]);
    expect(urlsDe(nav.replace)).toEqual([]);
  });

  it("Escape cierra la ficha y vuelve a la ancha", async () => {
    nav.params = new URLSearchParams("vista=tabla&ficha=e1");
    await pintar();
    await esperarFilas();
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(urlsDe(nav.push)).toEqual([expect.not.stringContaining("ficha=")]);
  });

  it("tocar otra vez la fila elegida la cierra", async () => {
    nav.params = new URLSearchParams("vista=tabla&ficha=e1");
    await pintar();
    await esperarFilas();
    await act(async () => { botonFila("e1")?.click(); });
    expect(urlsDe(nav.push)).toEqual([expect.not.stringContaining("ficha=")]);
  });

  it("atrás y adelante recorren los dos estados sin recargar la lista", async () => {
    await pintar();
    await esperarFilas();
    expect(container.querySelector(".lv-col-ficha")).toBeNull();
    nav.params = new URLSearchParams("vista=tabla&ficha=e2");
    await pintar();
    expect(container.querySelector(".lv-col-ficha")).not.toBeNull();
    nav.params = new URLSearchParams("vista=tabla");
    await pintar();
    await esperarFilas();
    expect(container.querySelector(".lv-col-ficha")).toBeNull();
    expect(container.querySelector("main")?.className).toContain("lv-ancha");
  });

  it("cambiar de pestaña conserva la estrategia elegida", async () => {
    nav.params = new URLSearchParams("vista=tabla&ficha=e1");
    await pintar();
    await esperarFilas();
    const botonSemana = [...container.querySelectorAll<HTMLButtonElement>(".lv-seg button")]
      .find((b) => b.textContent?.includes("Esta semana"));
    await act(async () => { botonSemana?.click(); });
    expect(urlsDe(nav.replace)).toEqual([expect.stringContaining("ficha=e1")]);
  });

  it("«Esta semana» también nace ancha sin elección automática", async () => {
    api.getPortada.mockResolvedValue({
      temporada: { id: 1, n_jornadas: 52 }, en_juego: null, ultima_cerrada: detalleSemana,
    });
    nav.params = new URLSearchParams("");
    await pintar();
    await esperarFilas();
    expect(container.querySelector("main")?.className).toContain("lv-ancha");
    expect(container.querySelector("[data-clave=\"e1\"] svg.lv-grafica")?.getAttribute("viewBox")).toBe("0 0 160 36");
    expect(urlsDe(nav.replace)).not.toContain(expect.stringContaining("ficha="));
  });

  it("cerrar A y abrir B antes de 200 ms no marca salida en B y pulsar A la reabre", async () => {
    media.reducido = false;
    nav.params = new URLSearchParams("vista=tabla&ficha=e1");
    nav.push.mockImplementation((url: string) => {
      const qs = String(url).includes("?") ? String(url).split("?")[1]! : "";
      nav.params = new URLSearchParams(qs);
    });
    try {
      await pintar();
      await esperarFilas();
      expect(container.querySelector(".lv-col-ficha")?.classList.contains("saliendo")).toBe(false);

      await act(async () => { botonFila("e1")?.click(); });
      expect(container.querySelector(".lv-col-ficha")?.classList.contains("saliendo")).toBe(true);

      // Pulsar A otra vez dentro de la ventana cancela la salida y la reabre.
      await act(async () => { botonFila("e1")?.click(); });
      expect(container.querySelector(".lv-col-ficha")?.classList.contains("saliendo")).toBe(false);
      expect(urlsDe(nav.push)).toEqual([]);

      // Cerrar A y elegir B antes de los 200 ms: B no hereda la clase de salida.
      await act(async () => { botonFila("e1")?.click(); });
      expect(container.querySelector(".lv-col-ficha")?.classList.contains("saliendo")).toBe(true);
      await act(async () => { botonFila("e2")?.click(); });
      expect(container.querySelector(".lv-col-ficha")?.classList.contains("saliendo")).toBe(false);
      expect(urlsDe(nav.push)).toEqual([expect.stringContaining("ficha=e2")]);
    } finally {
      nav.push.mockReset();
    }
  });
});
