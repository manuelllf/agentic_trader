// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { convertirFrase, enviarIntencion, type Catalogo, type Mercado, type PreviewSeleccion } from "@/lib/liga/api";
import { BarraInferior } from "./BarraInferior";
import { BloqueElige } from "./BloqueElige";
import { BloqueHoyEntran } from "./BloqueHoyEntran";
import { EstudioEstrategia } from "./EstudioEstrategia";
import { FaseFirmar } from "./FaseFirmar";
import { FrenteMercado } from "./FrenteMercado";
import { HojaAnadir } from "./HojaAnadir";
import { ManifiestoEditable } from "./ManifiestoEditable";
import { MuroEmpresas } from "./MuroEmpresas";
import { PantallaInicioCrear } from "./PantallaInicioCrear";
import { accionAlCerrarEstudio, estadoDePartida, estadoInicial, recetaDe } from "./estado";
import { CLAVE_GUIA_CREAR } from "./guia";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/lib/liga/api", () => ({
  convertirFrase: vi.fn(),
  enviarIntencion: vi.fn(),
  getCatalogoAmpliado: vi.fn(),
  previsualizar: vi.fn().mockResolvedValue({ cumplen_reglas: 12 }),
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

vi.mock("../_ui", () => ({
  BarraPestanas: () => <nav data-testid="tabbar" />,
  CabeceraApp: ({ titulo, derecha }: { titulo?: string; derecha?: React.ReactNode }) => (
    <header data-testid="cabecera">
      <span>{titulo}</span>
      <div>{derecha}</div>
    </header>
  ),
}));

vi.mock("@/components/Enlace", () => ({
  default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...p}>{children}</a>
  ),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/crear",
}));

vi.mock("../_ui/Hoja", () => ({
  Hoja: ({ abierta, titulo, children }: { abierta: boolean; titulo: string; children: React.ReactNode }) => (
    abierta ? <div role="dialog" aria-label={titulo}>{children}</div> : null
  ),
}));

const CATALOGO: Catalogo = {
  version: 2,
  sectores: { tech: "Tecnología", salud: "Salud" },
  reglas: [
    {
      clave: "barata",
      titulo: "PER máximo",
      grupo: "precio",
      frase: "que no pasen de PER {v}",
      forma: "numero",
      tope: true,
      parametros: [{ nombre: "max_per", etiqueta: "PER", tipo: "numero", minimo: 5, maximo: 60, paso: 1, defecto: 18 }],
    },
    {
      clave: "solo_sectores",
      titulo: "Solo sectores",
      grupo: "sectores",
      frase: "de {v}",
      forma: "sectores",
      parametros: [{ nombre: "sectores", etiqueta: "Sectores", tipo: "sectores", minimo: null, maximo: null, paso: null, defecto: null }],
    },
  ],
  presets: {
    equilibrado: { negocio: 20, precio: 20, deuda: 20, pronto: 20 },
    negocio: { negocio: 40, precio: 20, deuda: 20, pronto: 20 },
    precio: { negocio: 20, precio: 40, deuda: 20, pronto: 20 },
    solidez: { negocio: 20, precio: 20, deuda: 40, pronto: 20 },
  },
  estilos: [
    {
      clave: "calidad",
      reglas: [{ clave: "barata", params: { max_per: 20 } }],
      pesos: { negocio: 40, precio: 20, deuda: 20, pronto: 20 },
      n_empresas: 5,
      reparto: "igual",
      max_por_sector: 2,
    },
  ],
  pesos: {
    claves: ["negocio", "precio", "deuda", "pronto", "pregunta"],
    etiquetas: { negocio: "Negocio", precio: "Precio", deuda: "Solidez", pronto: "Pronto", pregunta: "Pregunta" },
    maximo: 50,
    paso: 5,
  },
  n_empresas: [3, 5, 7, 10],
  repartos: ["igual", "nota"],
  max_por_sector: 3,
  max_excluidas: 5,
};

const MERCADO: Mercado = {
  foto_id: 1,
  notas_del: null,
  n: 500,
  estilos: { calidad: { pasan: 36, entran: 5 } },
};

const PREVIA: PreviewSeleccion = {
  catalogo_version: 2,
  sin_peso: 0,
  explicacion: null,
  estado: "disponible",
  mensaje: "",
  plan_b: false,
  foto_id: 1,
  scan_run_id: 1,
  evaluadas: 500,
  cumplen_reglas: 36,
  candidatas_ordenadas: 36,
  seleccionadas: 2,
  sin_notas: 0,
  sin_respuesta: 0,
  saltadas_por_sector: 0,
  caja_pct: 0,
  elegidas: [
    { ticker: "AAPL", nombre: "Apple Inc.", corto: "Apple", sector: "tech", peso: 50, porque: "", nota: 88, mejor: "negocio" },
    { ticker: "JNJ", nombre: "Johnson & Johnson", corto: "J&J", sector: "salud", peso: 50, porque: "", nota: 81, mejor: "deuda" },
  ],
  conocidas: [
    { ticker: "AAPL", nombre: "Apple", estado: "entra" },
    { ticker: "MSFT", nombre: "Microsoft", estado: "cumple" },
    { ticker: "TSLA", nombre: "Tesla", estado: "no" },
  ],
};

let contenedor: HTMLDivElement | null = null;
let raiz: Root | null = null;

function montar(ui: React.ReactNode) {
  contenedor = document.createElement("div");
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
  act(() => {
    raiz!.render(ui);
  });
  return contenedor;
}

afterEach(() => {
  if (raiz) act(() => raiz!.unmount());
  contenedor?.remove();
  raiz = null;
  contenedor = null;
  vi.clearAllMocks();
});

describe("modelo del estudio", () => {
  it("filtra listas vacías al construir la receta", () => {
    const base = estadoInicial(CATALOGO);
    const rec = recetaDe({
      ...base,
      reglas: [
        { clave: "barata", params: { max_per: 18 } },
        { clave: "solo_sectores", params: { sectores: [] } },
      ],
    });
    expect(rec.reglas).toEqual([{ clave: "barata", params: { max_per: 18 } }]);
  });

  it("decide el cierre según si edita o tiene reglas", () => {
    expect(accionAlCerrarEstudio({ editando: true, numReglas: 2 })).toBe("descartar");
    expect(accionAlCerrarEstudio({ editando: false, numReglas: 0 })).toBe("dejar_borrador");
    expect(accionAlCerrarEstudio({ editando: false, numReglas: 2 })).toBe("guardar_lista");
  });

  it("arranca desde entrada de estilo manteniendo sus pesos y reglas", () => {
    const est = estadoDePartida({
      catalogo: CATALOGO,
      inicial: null,
      entrada: {
        reglas: [{ clave: "barata", params: { max_per: 20 } }],
        pesos: { negocio: 40, precio: 20, deuda: 20, pronto: 20, pregunta: 0 },
        n_empresas: 7,
      },
    });
    expect(est.reglas).toHaveLength(1);
    expect(est.n_empresas).toBe(7);
    expect(est.pesos.negocio).toBe(40);
    expect(est.pesos.pregunta).toBe(0);
  });
});

describe("PantallaInicioCrear", () => {
  it("abre el estudio con el estilo que llega por enlace, y no con uno que no existe", () => {
    const props = {
      catalogo: CATALOGO, mercado: MERCADO, borrador: null, ideaInicial: "", tieneEstrategias: false,
      avisoExterno: null, alLimpiarAviso: () => {}, alRefrescarCatalogo: () => {},
    };
    const abrir = vi.fn();
    montar(<PantallaInicioCrear {...props} estiloInicial="calidad" alAbrirEstudio={abrir} />);
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(abrir.mock.calls[0][0]).toMatchObject({ n_empresas: 5, reparto: "igual", max_por_sector: 2 });

    const otro = vi.fn();
    montar(<PantallaInicioCrear {...props} estiloInicial="inventado" alAbrirEstudio={otro} />);
    expect(otro).not.toHaveBeenCalled();
  });

  it("muestra cabecera sin segmentado de etapas ni enlace de intención y abre el estudio desde estilo o de cero", () => {
    const abrir = vi.fn();
    const div = montar(
      <PantallaInicioCrear
        catalogo={CATALOGO}
        mercado={MERCADO}
        borrador={null}
        ideaInicial=""
        tieneEstrategias={false}
        avisoExterno={null}
        alLimpiarAviso={() => {}}
        alRefrescarCatalogo={() => {}}
        alAbrirEstudio={abrir}
      />,
    );

    expect(div.querySelector(".cr-etapas")).toBeNull();
    expect(div.querySelector(".cr-dock-estudio")).toBeNull();
    expect(div.textContent).not.toContain("builder_intencion_abrir");
    expect(div.querySelector("h1")?.textContent).toBe("app_crear_que_buscas");
    expect(div.querySelector(".cr-ejemplo")).toBeNull();

    act(() => {
      div.querySelector<HTMLButtonElement>(".cr-estilo-card")?.click();
    });
    expect(div.querySelector('[role="dialog"]')).not.toBeNull();

    act(() => {
      div.querySelector<HTMLButtonElement>('[role="dialog"] .cr-boton')?.click();
    });
    expect(abrir).toHaveBeenCalledWith(expect.objectContaining({
      reglas: CATALOGO.estilos[0].reglas,
      n_empresas: 5,
    }));

    act(() => {
      div.querySelector<HTMLButtonElement>(".cr-desde-cero")?.click();
    });
    expect(abrir).toHaveBeenCalledWith({ idea: "", reglas: [], desdeCero: true });
  });

  it("propone reglas desde palabras con usePropuesta, muestra sin aplicar y abre al confirmar", async () => {
    vi.mocked(convertirFrase).mockResolvedValue({
      reglas: [{ clave: "barata", params: { max_per: 20 } }],
      interpretacion: [],
      propuesta: [
        { clave: "barata", params: { max_per: 20 }, fragmento: "que no estén caras", detalle: "PER máximo 20" },
      ],
      sin_aplicar: ["de moda"],
      cumplen: 18,
      quedan: 4,
      pesos: null,
      pregunta: null,
    });
    const matchMediaOriginal = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as unknown as typeof window.matchMedia;
    try {
      const abrir = vi.fn();
      const div = montar(
        <PantallaInicioCrear
          catalogo={CATALOGO}
          mercado={MERCADO}
          borrador={null}
          ideaInicial="Empresas que no estén caras y de moda"
          tieneEstrategias
          avisoExterno={null}
          alLimpiarAviso={() => {}}
          alRefrescarCatalogo={() => {}}
          alAbrirEstudio={abrir}
        />,
      );

      await act(async () => {
        div.querySelector<HTMLButtonElement>(".cr-caja-btn")?.click();
      });

      expect(convertirFrase).toHaveBeenCalledWith(
        "Empresas que no estén caras y de moda",
        undefined,
        expect.objectContaining({ ampliado: true }),
      );
      expect(div.querySelectorAll('[role="checkbox"]')).toHaveLength(1);
      expect(div.textContent).toContain("de moda");
      expect(abrir).not.toHaveBeenCalled();

      act(() => {
        div.querySelector<HTMLButtonElement>(".cr-prop-pie .cr-boton")?.click();
      });
      expect(abrir).toHaveBeenCalledWith(expect.objectContaining({
        idea: "Empresas que no estén caras y de moda",
        reglas: [{ clave: "barata", params: { max_per: 20 } }],
      }));
    } finally {
      window.matchMedia = matchMediaOriginal;
    }
  });
});

describe("guia visual de Crear", () => {
  const props = {
    catalogo: CATALOGO, mercado: MERCADO, borrador: null, ideaInicial: "", tieneEstrategias: false,
    avisoExterno: null, alLimpiarAviso: () => {}, alRefrescarCatalogo: () => {}, alAbrirEstudio: () => {},
  };

  it("en la primera vez el ejemplo es el placeholder, sin linea debajo y sin foco en la caja", () => {
    localStorage.clear();
    const div = montar(<PantallaInicioCrear {...props} />);
    expect(div.querySelector<HTMLTextAreaElement>(".cr-area")?.placeholder).toBe("app_crear_ejemplo_texto");
    expect(div.querySelector(".cr-ejemplo")).toBeNull();
    expect(div.querySelector(".cr-guia-foco")).toBeNull();
    expect(div.querySelector(".cr-caja-palabras")?.parentElement?.classList.contains("cr-guia-foco")).toBe(false);
    expect(div.textContent).not.toContain("guia_");
    localStorage.clear();
  });

  it("mantiene el ejemplo en la caja de palabras sin foco si no hay boton de ejemplo", () => {
    localStorage.clear();
    const div = montar(<PantallaInicioCrear {...props} ideaInicial="Empresas baratas" />);
    expect(div.querySelector(".cr-ejemplo")).toBeNull();
    expect(div.querySelector<HTMLTextAreaElement>(".cr-area")?.placeholder).toBe("app_crear_ejemplo_texto");
    expect(div.querySelector(".cr-guia-foco")).toBeNull();
    expect(div.querySelector(".cr-caja-palabras")?.parentElement?.classList.contains("cr-guia-foco")).toBe(false);
    expect(div.textContent).not.toContain("guia_");
    localStorage.clear();
  });

  it("sin estrategias mantiene el ejemplo en el placeholder y sin linea aunque la guia este consumida u omitida", () => {
    localStorage.clear();
    localStorage.setItem(CLAVE_GUIA_CREAR, JSON.stringify({ hechos: ["paso_ejemplo"], omitida: false }));
    const divTerminada = montar(<PantallaInicioCrear {...props} />);
    expect(divTerminada.querySelector<HTMLTextAreaElement>(".cr-area")?.placeholder).toBe("app_crear_ejemplo_texto");
    expect(divTerminada.querySelector(".cr-ejemplo")).toBeNull();
    expect(divTerminada.querySelector(".cr-guia-foco")).toBeNull();
    expect(divTerminada.textContent).not.toContain("guia_");
    act(() => raiz?.unmount());
    localStorage.clear();

    localStorage.setItem(CLAVE_GUIA_CREAR, JSON.stringify({ hechos: ["paso_ejemplo"], omitida: true }));
    const divOmitida = montar(<PantallaInicioCrear {...props} />);
    expect(divOmitida.querySelector<HTMLTextAreaElement>(".cr-area")?.placeholder).toBe("app_crear_ejemplo_texto");
    expect(divOmitida.querySelector(".cr-ejemplo")).toBeNull();
    expect(divOmitida.querySelector(".cr-guia-foco")).toBeNull();
    expect(divOmitida.textContent).not.toContain("guia_");
    localStorage.clear();
  });

  it("ignora la guia v1 consumida y mantiene el ejemplo con la clave nueva", () => {
    localStorage.clear();
    localStorage.setItem("vennett-guia-crear-v1", JSON.stringify({ hechos: ["paso_ejemplo"], omitida: false }));
    const div = montar(<PantallaInicioCrear {...props} />);
    expect(div.querySelector<HTMLTextAreaElement>(".cr-area")?.placeholder).toBe("app_crear_ejemplo_texto");
    expect(div.querySelector(".cr-ejemplo")).toBeNull();
    expect(div.querySelector(".cr-guia-foco")).toBeNull();
    localStorage.clear();
  });

  it("con estrategias propias usa el placeholder normal, sin ejemplo ni foco", () => {
    localStorage.clear();
    const div = montar(<PantallaInicioCrear {...props} tieneEstrategias />);
    expect(div.querySelector(".cr-guia-foco")).toBeNull();
    expect(div.querySelector(".cr-ejemplo")).toBeNull();
    expect(div.querySelector<HTMLTextAreaElement>(".cr-area")?.placeholder).toBe("app_crear_placeholder");
    expect(div.textContent).not.toContain("guia_");
    localStorage.clear();
  });
});

describe("piezas del Estudio", () => {
  it("ManifiestoEditable permite tocar una regla y añadir otra", () => {
    const tocar = vi.fn();
    const anadir = vi.fn();
    const div = montar(
      <ManifiestoEditable
        reglas={[{ clave: "barata", params: { max_per: 18 } }]}
        catalogo={CATALOGO}
        nombres={{}}
        alTocarRegla={tocar}
        alAnadirRegla={anadir}
      />,
    );
    expect(div.textContent).toContain("que no pasen de PER 18");
    act(() => div.querySelector<HTMLElement>(".cr-mani-regla")?.click());
    expect(tocar).toHaveBeenCalledWith(0);
    act(() => div.querySelector<HTMLElement>(".cr-mani-anadir")?.click());
    expect(anadir).toHaveBeenCalled();
  });

  it("BloqueElige cambia número de empresas y abre prioridad", () => {
    const cambiar = vi.fn();
    const prioridad = vi.fn();
    const div = montar(
      <BloqueElige
        catalogo={CATALOGO}
        reglas={[{ clave: "barata", params: { max_per: 18 } }]}
        nEmpresas={5}
        reparto="igual"
        maxPorSector={0}
        cadaDia1="revisar"
        pesos={{ negocio: 20, precio: 20, deuda: 20, pronto: 20, pregunta: 0 }}
        alCambiar={cambiar}
        alAjustarPrioridad={prioridad}
      />,
    );
    expect(div.querySelector(".cr-elige")).not.toBeNull();
    expect(div.querySelector(".cr-guia-foco")).toBeNull();
    expect(div.querySelector<HTMLElement>(".cr-elige")?.style.outline).toBe("");
    const btn7 = Array.from(div.querySelectorAll<HTMLButtonElement>(".cr-elige-opcion")).find((b) => b.textContent === "7");
    act(() => btn7?.click());
    expect(cambiar).toHaveBeenCalledWith({ n_empresas: 7 });
    act(() => div.querySelector<HTMLButtonElement>(".cr-enlace")?.click());
    expect(prioridad).toHaveBeenCalled();
  });

  it("BloqueHoyEntran muestra elegidas, excluye y recupera", () => {
    const abrir = vi.fn();
    const excluir = vi.fn();
    const recuperar = vi.fn();
    const div = montar(
      <BloqueHoyEntran
        previa={PREVIA}
        nEmpresas={5}
        sectores={CATALOGO.sectores}
        excluidas={["MSFT"]}
        nombres={{ MSFT: "Microsoft" }}
        alAbrirEmpresa={abrir}
        alExcluir={excluir}
        alRecuperar={recuperar}
      />,
    );
    expect(div.textContent).toContain("Apple");
    expect(div.textContent).toContain("Microsoft");
    act(() => div.querySelector<HTMLButtonElement>(".cr-hoy-info")?.click());
    expect(abrir).toHaveBeenCalledWith(PREVIA.elegidas[0]);
    act(() => div.querySelector<HTMLButtonElement>(".cr-hoy-cambiar")?.click());
    expect(excluir).toHaveBeenCalledWith("AAPL", "Apple");
    act(() => div.querySelector<HTMLButtonElement>(".cr-quitadas .cr-hoy-cambiar")?.click());
    expect(recuperar).toHaveBeenCalledWith("MSFT");
  });

  it("BloqueHoyEntran no afirma que ninguna cumple mientras la previa no ha llegado", () => {
    const props = {
      nEmpresas: 5, sectores: CATALOGO.sectores, excluidas: [], nombres: {},
      alAbrirEmpresa: vi.fn(), alExcluir: vi.fn(), alRecuperar: vi.fn(),
    };
    const div = montar(<BloqueHoyEntran previa={null} {...props} />);
    expect(div.textContent).not.toContain("app_crear_ninguna_afloja");
    expect(div.textContent).toContain("common_cargando");
  });

  it("BloqueHoyEntran distingue error y sin_datos de un cero real", () => {
    const props = {
      nEmpresas: 5, sectores: CATALOGO.sectores, excluidas: [], nombres: {},
      alAbrirEmpresa: vi.fn(), alExcluir: vi.fn(), alRecuperar: vi.fn(),
    };
    const fallo = montar(<BloqueHoyEntran previa={null} fallo {...props} />);
    expect(fallo.textContent).not.toContain("app_crear_ninguna_afloja");
    expect(fallo.textContent).toContain("app_error_generico");
    act(() => raiz?.unmount());
    contenedor?.remove();
    const sinDatos = montar(
      <BloqueHoyEntran previa={{ ...PREVIA, estado: "sin_datos", cumplen_reglas: null, elegidas: [] }} {...props} />,
    );
    expect(sinDatos.textContent).not.toContain("app_crear_ninguna_afloja");
    expect(sinDatos.textContent).toContain("app_error_generico");
    act(() => raiz?.unmount());
    contenedor?.remove();
    const realCero = montar(<BloqueHoyEntran previa={{ ...PREVIA, elegidas: [] }} {...props} />);
    expect(realCero.textContent).toContain("app_crear_ninguna_afloja");
  });

  it("FrenteMercado pinta beta con dos decimales y ceros finales", () => {
    const perfil = {
      cartera: { per: 12.3, margen_operativo: 10, crecimiento: 5, dividendo_medio: 2, beta: 1.2 },
      mercado: { per: 15, margen_operativo: 8, crecimiento: 4, dividendo_medio: 1.5, beta: 1 },
      tamanos: {},
      sectores: [],
    };
    const div = montar(<FrenteMercado perfil={perfil} sectores={{}} />);
    expect(div.textContent).toContain("1,20");
    expect(div.textContent).toContain("1,00");
  });

  it("MuroEmpresas y BarraInferior responden a toques", () => {
    const tocar = vi.fn();
    const cartera = vi.fn();
    const seguir = vi.fn();
    const div = montar(
      <>
        <MuroEmpresas conocidas={PREVIA.conocidas} elegidas={PREVIA.elegidas} alTocar={tocar} />
        <BarraInferior entran={2} cumplen={36} textoBoton="Continuar" deshabilitado={false} alAbrirCartera={cartera} alPulsarBoton={seguir} />
      </>,
    );
    expect(div.querySelector(".cr-muro-tiles")?.getAttribute("role")).toBeNull();
    const tiles = [...div.querySelectorAll(".cr-muro-tile")];
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.every((t) => t.getAttribute("role") === null)).toBe(true);
    act(() => div.querySelector<HTMLButtonElement>(".cr-muro-tile.no")?.click());
    expect(tocar).toHaveBeenCalledWith(PREVIA.conocidas![2]);
    act(() => div.querySelector<HTMLButtonElement>(".cr-dock-est-resumen")?.click());
    expect(cartera).toHaveBeenCalled();
    act(() => div.querySelector<HTMLButtonElement>(".cr-dock-est-btn")?.click());
    expect(seguir).toHaveBeenCalled();
  });

  it("FaseFirmar exige declaración al publicar y muestra botón de firma", () => {
    const cambiar = vi.fn();
    const firmar = vi.fn();
    const base = { ...estadoInicial(CATALOGO), nombre: "Mi cartera", visibilidad: "publicada" as const, declara: null };
    const div = montar(
      <FaseFirmar
        estado={base}
        catalogo={CATALOGO}
        previa={PREVIA}
        nombres={{}}
        errorNombre={false}
        editando={false}
        ocupado={false}
        faltaDeclarar
        alCambiar={cambiar}
        alLimpiarErrorNombre={() => {}}
        alFirmar={firmar}
      />,
    );
    expect(div.querySelector(".cr-firmar-nombre-caja")).not.toBeNull();
    expect(div.querySelector(".cr-guia-foco")).toBeNull();
    expect(div.querySelector<HTMLElement>(".cr-firmar-nombre-caja")?.style.outline).toBe("");
    expect(div.textContent).toContain("app_crear_contesta_publicar");
    const btnFirmar = div.querySelector<HTMLButtonElement>(".cr-firmar-acciones-esc .cr-boton");
    expect(btnFirmar?.disabled).toBe(true);
  });

  it("HojaAnadir filtra reglas, oculta no ofrecidas y envía sugerencia de medida", async () => {
    const catalogoConOculta: Catalogo = {
      ...CATALOGO,
      reglas: [
        ...CATALOGO.reglas,
        {
          clave: "oculta",
          titulo: "Oculta",
          ofrecida: false,
          grupo: "precio",
          parametros: [],
        },
      ],
    };
    const alAnadir = vi.fn();
    const alCambiarReglas = vi.fn();
    const alAvisar = vi.fn();
    const alCerrar = vi.fn();
    const div = montar(
      <HojaAnadir
        abierta
        catalogo={catalogoConOculta}
        mercado={MERCADO}
        reglas={[]}
        alCerrar={alCerrar}
        alAnadir={alAnadir}
        alCambiarReglas={alCambiarReglas}
        alAvisar={alAvisar}
        alUsarPalabras={() => {}}
        quedan={null}
      />,
    );

    expect(div.querySelectorAll(".cr-hoja-fila-btn")).toHaveLength(2);
    expect(div.textContent).not.toContain("Oculta");

    const busca = div.querySelector<HTMLInputElement>(".cr-busca-campo")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(busca, "sectores");
      busca.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(div.querySelectorAll(".cr-hoja-fila-btn")).toHaveLength(1);

    act(() => div.querySelector<HTMLButtonElement>(".cr-hoja-fila-btn")?.click());
    expect(alCambiarReglas).toHaveBeenCalledTimes(1);
    expect(alAnadir).toHaveBeenCalledTimes(1);

    act(() => div.querySelector<HTMLButtonElement>(".cr-accion-texto")?.click());
    const area = div.querySelector<HTMLTextAreaElement>(".cr-medida-area")!;
    const enviarBtn = div.querySelector<HTMLButtonElement>(".cr-medida-form .cr-boton")!;
    expect(enviarBtn.disabled).toBe(true);

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "  Dividendos  ");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    vi.mocked(enviarIntencion).mockResolvedValueOnce("Límite diario alcanzado.");
    await act(async () => enviarBtn.click());
    expect(enviarIntencion).toHaveBeenCalledWith("Dividendos");
    expect(div.querySelector('[role="alert"]')?.textContent).toBe("Límite diario alcanzado.");

    vi.mocked(enviarIntencion).mockResolvedValueOnce(null);
    await act(async () => enviarBtn.click());
    expect(alCerrar).toHaveBeenCalled();
    expect(alAvisar).toHaveBeenCalledWith("app_crear_medida_ok");
  });

  it("HojaAnadir cambia a Con tus palabras y envia la frase al usar palabras", () => {
    const alUsarPalabras = vi.fn();
    const alCerrar = vi.fn();
    const div = montar(
      <HojaAnadir
        abierta
        catalogo={CATALOGO}
        mercado={MERCADO}
        reglas={[]}
        alCerrar={alCerrar}
        alAnadir={() => {}}
        alCambiarReglas={() => {}}
        alAvisar={() => {}}
        alUsarPalabras={alUsarPalabras}
        quedan={5}
      />,
    );

    const modos = Array.from(div.querySelectorAll<HTMLButtonElement>(".cr-modo-opcion"));
    expect(modos).toHaveLength(2);
    expect(modos[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(modos[1]?.getAttribute("aria-pressed")).toBe("false");
    expect(div.querySelector(".cr-busca-campo")).not.toBeNull();

    act(() => modos[1]?.click());
    expect(div.querySelector(".cr-busca-campo")).toBeNull();
    const area = div.querySelector<HTMLTextAreaElement>(".cr-area")!;
    expect(area.placeholder).toBe("app_crear_anadir_placeholder");

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "  Empresas con dividendo  ");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => div.querySelector<HTMLButtonElement>(".cr-caja-btn")?.click());
    expect(alUsarPalabras).toHaveBeenCalledWith("  Empresas con dividendo  ");
    expect(alCerrar).toHaveBeenCalled();
  });

  it("HojaAnadir busca en campos extra, prefijos y filtra por todos los tokens", () => {
    const catalogoBusqueda: Catalogo = {
      ...CATALOGO,
      reglas: [
        {
          clave: "margen",
          titulo: "Rentabilidad alta",
          grupo: "precio",
          parametros: [],
        },
        {
          clave: "calidad",
          titulo: "Calidad extrema",
          grupo: "precio",
          ayuda: "Exige rentabilidad sobre el patrimonio",
          parametros: [],
        },
        {
          clave: "deuda_baja",
          titulo: "Deuda baja",
          grupo: "deuda",
          parametros: [{ nombre: "roe", etiqueta: "Rentabilidad", tipo: "numero", minimo: 0, maximo: 100, paso: 1, defecto: 15 }],
        },
      ],
    };
    const div = montar(
      <HojaAnadir
        abierta
        catalogo={catalogoBusqueda}
        mercado={MERCADO}
        reglas={[]}
        alCerrar={() => {}}
        alAnadir={() => {}}
        alCambiarReglas={() => {}}
        alAvisar={() => {}}
        alUsarPalabras={() => {}}
        quedan={null}
      />,
    );
    const busca = div.querySelector<HTMLInputElement>(".cr-busca-campo")!;
    const escribir = (texto: string) => {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(busca, texto);
        busca.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    escribir("rentab");
    expect(div.querySelectorAll(".cr-hoja-fila-btn")).toHaveLength(3);
    expect(Array.from(div.querySelectorAll(".cr-anadir-grupo-t")).map((n) => n.textContent)).toEqual([
      "builder_grupo_precio",
      "builder_grupo_deuda",
    ]);
    const titulos = () => Array.from(div.querySelectorAll(".cr-hoja-fila-t")).map((n) => n.textContent);
    expect(titulos()).toEqual(["Rentabilidad alta", "Calidad extrema", "Deuda baja"]);

    escribir("rentables deuda");
    expect(titulos()).toEqual(["Deuda baja"]);
  });
});

describe("Estudio con palabras dentro de Anadir regla", () => {
  it("muestra la caja de palabras solo en la hoja y propone la frase al enviar", async () => {
    vi.mocked(convertirFrase).mockResolvedValue({
      reglas: [],
      interpretacion: [],
      propuesta: [],
      sin_aplicar: [],
      cumplen: 0,
      quedan: 4,
      pesos: null,
      pregunta: null,
    });
    const div = montar(
      <EstudioEstrategia
        catalogo={CATALOGO}
        mercado={MERCADO}
        inicial={null}
        alRefrescarCatalogo={() => {}}
      />,
    );
    expect(div.querySelector(".cr-mas-palabras")).toBeNull();
    expect(div.querySelector('[placeholder="app_crear_anadir_placeholder"]')).toBeNull();
    expect(div.querySelector(".cr-area")).toBeNull();

    act(() => div.querySelector<HTMLElement>(".cr-mani-anadir")?.click());
    expect(div.querySelector('[role="dialog"]')).not.toBeNull();
    expect(div.querySelector(".cr-area")).toBeNull();

    const botonesModo = Array.from(div.querySelectorAll<HTMLButtonElement>('[role="dialog"] .cr-modo-opcion'));
    act(() => botonesModo[1]?.click());
    const area = div.querySelector<HTMLTextAreaElement>('[role="dialog"] .cr-area')!;
    expect(area.placeholder).toBe("app_crear_anadir_placeholder");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "Empresas con dividendo");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      div.querySelector<HTMLButtonElement>('[role="dialog"] .cr-caja-btn')?.click();
    });
    expect(convertirFrase).toHaveBeenCalledWith(
      "Empresas con dividendo",
      undefined,
      expect.objectContaining({ ampliado: true }),
    );
    expect(div.querySelector(".cr-modo-fila")).toBeNull();
  });
});
