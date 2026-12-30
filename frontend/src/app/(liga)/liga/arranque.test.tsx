// @vitest-environment jsdom
// Arranque de /liga con el SesionProvider y la página reales; solo la red está simulada
// (getSession de Supabase y las llamadas a la API de la liga vía @/lib/liga/api).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import leagueEs from "@vennett/textos/messages/es/league.json";
import commonEs from "@vennett/textos/messages/es/common.json";
import { fijar, invalidar } from "@/lib/liga/cache";
import type { Clasificacion, Yo } from "@/lib/liga/api";
import Liga from "./page";
import { SesionProvider } from "../_sesion/SesionContext";

function diferido<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const p = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { p, resolve, reject };
}

const sesionFake = vi.hoisted(() => {
  let listener: ((ev: string, s: unknown) => void) | null = null;
  const control = {
    getSession: null as null | (() => Promise<unknown>),
    emitir(sesion: unknown) { listener?.("EVENTO", sesion); },
  };
  const cliente = {
    auth: {
      getSession: () => (control.getSession ? control.getSession()
        : Promise.resolve({ data: { session: null } })),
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

const nav = vi.hoisted(() => ({ params: new URLSearchParams("vista=tabla") }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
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
  getJornadaPublica: vi.fn(), getYo: vi.fn(),
}));
vi.mock("@/lib/liga/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/api")>();
  return { ...real, ...api };
});
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const messages = { ...commonEs, ...leagueEs };
const YO_MIA: Yo = {
  pendiente: false, alias: "mia", plan: "gratis", puede_crear_liga: false,
  roles: ["usuario"], admin: false, aal2: false, idioma: "es",
};
const SESION_MIA = { user: { id: "u-mia", email: "mia@prueba.local" } };

function clasificacionCon(nombre: string): Clasificacion {
  return {
    temporada: { id: 1, n_jornadas: 52 } as Clasificacion["temporada"],
    total: 1,
    filas: [{
      posicion: 1,
      equipo: {
        id: "e1", nombre, casa: null, autor: "otro",
        escudo: { forma: "circulo", dibujo: "liso", color1: "#0B6E68", color2: null, iniciales: null },
      },
      jornadas: 1, dif_sp: 0, acumulado: null, movimiento: null, serie: [],
    }],
    mias: [],
  };
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // Sin escritorio en el arranque: dos columnas solo con matchMedia real a partir de 1024.
  window.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false, onchange: null } as MediaQueryList);
  sesionFake.control.getSession = null;
  nav.params = new URLSearchParams("vista=tabla");
  for (const clave of ["portada", "yo", "clasificacion:", "clasificacion:mia", "jornadas-recientes"]) {
    invalidar(clave);
  }
  api.getPortada.mockReset();
  api.getClasificacion.mockReset();
  api.getJornadasRecientes.mockReset();
  api.getJornadaPublica.mockReset();
  api.getYo.mockReset();
  api.getPortada.mockResolvedValue({ temporada: { id: 1, n_jornadas: 52 }, en_juego: null });
  api.getClasificacion.mockResolvedValue(clasificacionCon("TablaAnonima"));
  api.getJornadasRecientes.mockResolvedValue({ jornadas: [] });
  api.getJornadaPublica.mockResolvedValue(undefined);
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
  });
}

async function soltar() {
  await act(async () => { await Promise.resolve(); });
}

const llamadasClasificacion = () =>
  api.getClasificacion.mock.calls.map((c) => (c[0] as { alias?: string }).alias);

const sesionDentro = () => ({ data: { session: SESION_MIA } });

describe("arranque de /liga: la tabla pública nunca espera a la sesión ni a yo", () => {
  it("sin sesión: la anónima sale al montar, en paralelo con portada, una sola vez", async () => {
    const portada = diferido<unknown>();
    api.getPortada.mockImplementation(() => portada.p);
    await pintar();
    expect(api.getPortada).toHaveBeenCalled();
    expect(llamadasClasificacion()).toEqual([undefined]);
    expect(api.getJornadasRecientes).toHaveBeenCalledTimes(1);
    await soltar();
    expect(api.getYo).not.toHaveBeenCalled();
    await act(async () => { portada.resolve({ temporada: { id: 1, n_jornadas: 52 }, en_juego: null }); });
    expect(llamadasClasificacion()).toEqual([undefined]);
  });

  it("con sesión y yo lento: la anónima pinta antes de que llegue el alias, y luego lo sustituye sin hueco", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    const yo = diferido<Yo | null>();
    api.getYo.mockImplementation(() => yo.p);
    const alias = diferido<unknown>();
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia" ? alias.p : Promise.resolve(clasificacionCon("TablaAnonima"))));
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);
    expect(container.textContent).toContain("TablaAnonima");

    await act(async () => { yo.resolve(YO_MIA); });
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    // La del alias aún no llegó: se sigue viendo la anónima, sin esqueleto ni error.
    expect(container.textContent).toContain("TablaAnonima");
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");

    await act(async () => { alias.resolve(clasificacionCon("TablaConAlias")); });
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
  });

  it("si la primera respuesta ya trae lo propio: una sola petición de clasificación", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    const conPropias = clasificacionCon("TablaPropia");
    api.getClasificacion.mockImplementation((op: { propias?: boolean }) =>
      Promise.resolve(op.propias ? { ...conPropias, propias: true, mias: conPropias.filas }
        : clasificacionCon("TablaAnonima")));
    await pintar();
    await soltar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);
    expect(container.textContent).toContain("TablaPropia");
  });

  it("con sesión y yo que nunca responde: la tabla pública queda visible", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockImplementation(() => new Promise<Yo | null>(() => {}));
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);
    expect(container.textContent).toContain("TablaAnonima");
  });

  it("con sesión y yo fallido o sin alias: una sola anónima y sin pantalla de error", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockRejectedValue(new Error("red"));
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);
    expect(container.textContent).toContain("TablaAnonima");
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");
  });

  it("getSession lento y sin sesión: la anónima sale al montar sin esperar a la sesión", async () => {
    const sesion = diferido<unknown>();
    sesionFake.control.getSession = () => sesion.p;
    await pintar();
    expect(llamadasClasificacion()).toEqual([undefined]);
    await act(async () => { sesion.resolve({ data: { session: null } }); });
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);
    expect(api.getYo).not.toHaveBeenCalled();
    expect(container.textContent).toContain("TablaAnonima");
  });

  it("getSession que nunca responde: la anónima sale al montar igualmente", async () => {
    sesionFake.control.getSession = () => new Promise<unknown>(() => {});
    await pintar();
    expect(llamadasClasificacion()).toEqual([undefined]);
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
  });
});

describe("arranque de /liga: la del alias sustituye, nunca duplica ni retrocede", () => {
  it("la del alias espera a la anónima y la sustituye al llegar, sin retroceder", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    const anonima = diferido<unknown>();
    const alias = diferido<unknown>();
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia" ? alias.p : anonima.p));
    await pintar();
    await soltar();
    // La del alias no sale hasta saber si la primera ya trae lo propio.
    expect(llamadasClasificacion()).toEqual([undefined]);
    await act(async () => { anonima.resolve(clasificacionCon("TablaAnonima")); });
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    await act(async () => { alias.resolve(clasificacionCon("TablaConAlias")); });
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");
    expect(container.textContent).not.toContain("TablaAnonima");
  });

  it("la del alias falla con la anónima en pantalla: la tabla se queda, sin error", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia" ? Promise.resolve("Error de prueba")
        : Promise.resolve(clasificacionCon("TablaAnonima"))));
    await pintar();
    await soltar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    expect(container.textContent).toContain("TablaAnonima");
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");
  });

  it("entrar con la página abierta: sale la del alias una vez y sustituye", async () => {
    await pintar();
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
    api.getYo.mockResolvedValue(YO_MIA);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      Promise.resolve(clasificacionCon(op.alias === "mia" ? "TablaConAlias" : "TablaAnonima")));
    await act(async () => { sesionFake.control.emitir(SESION_MIA); });
    await soltar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    expect(container.textContent).toContain("TablaConAlias");
  });

  it("salir con la página abierta: no sale ninguna del alias y la tabla vuelve a la anónima", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      Promise.resolve(clasificacionCon(op.alias === "mia" ? "TablaConAlias" : "TablaAnonima")));
    await pintar();
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");
    await act(async () => { sesionFake.control.emitir(SESION_MIA); });
    await act(async () => { sesionFake.control.emitir(null); });
    await soltar();
    await soltar();
    expect(llamadasClasificacion().filter((a) => a === "mia")).toHaveLength(1);
    expect(container.textContent).toContain("TablaAnonima");
    expect(container.textContent).not.toContain("TablaConAlias");
  });

  it("caché caliente con el alias ya sabido: salen la anónima y la del alias, manda la del alias", async () => {
    fijar("yo", YO_MIA);
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      Promise.resolve(clasificacionCon(op.alias === "mia" ? "TablaConAlias" : "TablaAnonima")));
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    expect(container.textContent).toContain("TablaConAlias");
  });

  it("caché caliente con yo y clasificación del alias: ninguna petición de clasificación", async () => {
    fijar("yo", YO_MIA);
    fijar("clasificacion:mia", clasificacionCon("TablaConAlias"));
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([]);
    expect(container.textContent).toContain("TablaConAlias");
  });

  it("con la del alias ya en caché al montar y su revalidación fallida: la tabla se queda y la buena la sustituye", async () => {
    fijar("yo", YO_MIA);
    fijar("clasificacion:mia", clasificacionCon("TablaConAlias"));
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([]);
    expect(container.textContent).toContain("TablaConAlias");

    // Como la API real: el error vuelve como texto, no como rechazo. Con una tabla ya
    // enseñada, ese error no la sustituye: se queda hasta que llegue una buena.
    api.getClasificacion
      .mockResolvedValueOnce("Error de prueba")
      .mockResolvedValue(clasificacionCon("TablaAliasNueva"));
    await act(async () => { invalidar("clasificacion:mia"); });
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");
    await act(async () => { invalidar("clasificacion:mia"); });
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaAliasNueva");
  });
});

describe("arranque de /liga: dos lecturas a la vez, yo antes que la anónima", () => {
  const sinEsqueletoNiError = () => {
    expect(container.querySelector(".lv-esqueleto")).toBeNull();
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");
  };

  it("yo llega antes que la anónima: al llegar esta se pinta, y la del alias la sustituye sin hueco", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    const yo = diferido<Yo | null>();
    const anonima = diferido<unknown>();
    const alias = diferido<unknown>();
    api.getYo.mockImplementation(() => yo.p);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia" ? alias.p : anonima.p));
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);

    await act(async () => { yo.resolve(YO_MIA); });
    await soltar();
    // La del alias espera a la anónima: si esta ya trae lo propio, no hace falta pedirla.
    expect(llamadasClasificacion()).toEqual([undefined]);

    await act(async () => { anonima.resolve(clasificacionCon("TablaAnonima")); });
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    sinEsqueletoNiError();

    await act(async () => { alias.resolve(clasificacionCon("TablaConAlias")); });
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");
    sinEsqueletoNiError();
  });

  it("yo llega antes que la anónima y la del alias falla: la anónima se queda, sin error ni esqueleto", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    const anonima = diferido<unknown>();
    const alias = diferido<unknown>();
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia" ? alias.p : anonima.p));
    await pintar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);

    await act(async () => { anonima.resolve(clasificacionCon("TablaAnonima")); });
    await soltar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    expect(container.textContent).toContain("TablaAnonima");
    sinEsqueletoNiError();

    await act(async () => { alias.resolve("Error de prueba"); });
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
    sinEsqueletoNiError();
  });

  it("la anónima falla y la del alias llega después: el error de la anónima sale y luego lo sustituye el alias", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    const yo = diferido<Yo | null>();
    const anonima = diferido<unknown>();
    const alias = diferido<unknown>();
    api.getYo.mockImplementation(() => yo.p);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia" ? alias.p : anonima.p));
    await pintar();
    await soltar();
    await act(async () => { yo.resolve(YO_MIA); });
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined]);

    await act(async () => { anonima.resolve("Error de prueba"); });
    await soltar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    expect(container.textContent).toContain("No se pudo cargar la clasificación");

    await act(async () => { alias.resolve(clasificacionCon("TablaConAlias")); });
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");
    sinEsqueletoNiError();
  });

  it("las dos fallan: se enseña el error de la anónima y Reintentar pide solo la anónima", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    let anonimas = 0;
    api.getClasificacion.mockImplementation((op: { alias?: string }) => {
      if (op.alias === "mia") return Promise.resolve("Error del alias");
      anonimas++;
      return Promise.resolve(anonimas === 1 ? "Error de la anónima" : clasificacionCon("TablaAnonima"));
    });
    await pintar();
    await soltar();
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    expect(container.textContent).toContain("No se pudo cargar la clasificación");
    expect(container.textContent).toContain("Error de la anónima");

    const boton = [...container.querySelectorAll("button")]
      .find((b) => b.textContent?.includes("Reintentar")) as HTMLButtonElement;
    expect(boton).toBeTruthy();
    await act(async () => { boton.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia", undefined]);
    expect(container.textContent).toContain("TablaAnonima");
    sinEsqueletoNiError();
  });

  it("yo llega después de pintar la anónima y la del alias falla: la tabla se queda", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    const yo = diferido<Yo | null>();
    const alias = diferido<unknown>();
    api.getYo.mockImplementation(() => yo.p);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia" ? alias.p : Promise.resolve(clasificacionCon("TablaAnonima"))));
    await pintar();
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");

    await act(async () => { yo.resolve(YO_MIA); });
    await soltar();
    expect(llamadasClasificacion()).toEqual([undefined, "mia"]);
    expect(container.textContent).toContain("TablaAnonima");
    sinEsqueletoNiError();

    await act(async () => { alias.resolve("Error de prueba"); });
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
    sinEsqueletoNiError();
  });

  it("tras salir sin INITIAL_SESSION, la caché de yo no enseña la tabla del alias anterior", async () => {
    fijar("yo", YO_MIA);
    fijar("clasificacion:mia", clasificacionCon("TablaConAlias"));
    fijar("clasificacion:", clasificacionCon("TablaAnonima"));
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      Promise.resolve(clasificacionCon(op.alias === "mia" ? "TablaConAlias" : "TablaAnonima")));
    await pintar();
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");
    expect(llamadasClasificacion()).toEqual([]);

    await act(async () => { sesionFake.control.emitir(null); });
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
    expect(container.textContent).not.toContain("TablaConAlias");
    expect(llamadasClasificacion()).toEqual([]);
  });
});

describe("refresco fallido al volver a la pestaña: la última tabla buena se queda", () => {
  // Volver a la pestaña con la ventana vencida revalida: en el test se fuerza con la
  // invalidación de la clave, que es quien manda revalidar sin esperar a que venza.
  async function alVolver(clave: string) {
    await act(async () => { invalidar(clave); });
    await soltar();
    await soltar();
    await soltar();
  }

  it("pública (sin sesión): el fallo no sustituye la tabla y una buena posterior sí", async () => {
    const respuestas: (Clasificacion | string)[] = [
      clasificacionCon("TablaAnonima"), "Error de prueba", clasificacionCon("TablaBuena"),
    ];
    api.getClasificacion.mockImplementation(() =>
      Promise.resolve(respuestas.shift() ?? clasificacionCon("TablaBuena")));
    await pintar();
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");

    await alVolver("clasificacion:");
    expect(container.textContent).toContain("TablaAnonima");
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");

    await alVolver("clasificacion:");
    expect(container.textContent).toContain("TablaBuena");
  });

  it("del alias: el fallo no sustituye su tabla (aunque la pública esté bien) y una buena sí", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    const delAlias: (Clasificacion | string)[] = [
      clasificacionCon("TablaConAlias"), "Error de prueba", clasificacionCon("TablaAliasNueva"),
    ];
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia"
        ? Promise.resolve(delAlias.shift() ?? clasificacionCon("TablaAliasNueva"))
        : Promise.resolve(clasificacionCon("TablaAnonima"))));
    await pintar();
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");

    await alVolver("clasificacion:mia");
    expect(container.textContent).toContain("TablaConAlias");
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");

    await alVolver("clasificacion:mia");
    expect(container.textContent).toContain("TablaAliasNueva");
  });

  it("tras el fallo del alias, salir olvida su tabla y se ve la pública", async () => {
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    const delAlias: (Clasificacion | string)[] = [
      clasificacionCon("TablaConAlias"), "Error de prueba",
    ];
    api.getClasificacion.mockImplementation((op: { alias?: string }) =>
      (op.alias === "mia"
        ? Promise.resolve(delAlias.shift() ?? "Error de prueba")
        : Promise.resolve(clasificacionCon("TablaAnonima"))));
    await pintar();
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");

    await alVolver("clasificacion:mia");
    expect(container.textContent).toContain("TablaConAlias");

    await act(async () => { sesionFake.control.emitir(null); });
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaAnonima");
    expect(container.textContent).not.toContain("TablaConAlias");
    expect(container.textContent).not.toContain("No se pudo cargar la clasificación");
  });

  it("tras el fallo del alias, cambiar de cuenta olvida su tabla", async () => {
    invalidar("clasificacion:otro");
    sesionFake.control.getSession = async () => sesionDentro();
    api.getYo.mockResolvedValue(YO_MIA);
    const delAlias: (Clasificacion | string)[] = [
      clasificacionCon("TablaConAlias"), "Error de prueba",
    ];
    api.getClasificacion.mockImplementation((op: { alias?: string }) => {
      if (op.alias === "mia") return Promise.resolve(delAlias.shift() ?? "Error de prueba");
      if (op.alias === "otro") return Promise.resolve(clasificacionCon("TablaOtro"));
      return Promise.resolve(clasificacionCon("TablaAnonima"));
    });
    await pintar();
    await soltar();
    await soltar();
    expect(container.textContent).toContain("TablaConAlias");

    await alVolver("clasificacion:mia");
    expect(container.textContent).toContain("TablaConAlias");

    // Primero se fija la cuenta anterior en el proveedor: al cambiar el uid, el árbol se
    // remonta y la caché privada (yo incluida) se limpia y se vuelve a pedir.
    await act(async () => { sesionFake.control.emitir(SESION_MIA); });
    api.getYo.mockResolvedValue({ ...YO_MIA, alias: "otro" });
    await act(async () => {
      sesionFake.control.emitir({ user: { id: "u-otro", email: "otro@prueba.local" } });
    });
    for (let i = 0; i < 8; i++) {
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    }
    expect(container.textContent).not.toContain("TablaConAlias");
    expect(container.textContent).toContain("TablaOtro");
  });
});
