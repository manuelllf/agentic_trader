// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Catalogo, Mercado, PreviewSeleccion } from "@/lib/liga/api";
import { BarraInferior } from "./BarraInferior";
import { BloqueElige } from "./BloqueElige";
import { BloqueHoyEntran } from "./BloqueHoyEntran";
import { FaseFirmar } from "./FaseFirmar";
import { ManifiestoEditable } from "./ManifiestoEditable";
import { MuroEmpresas } from "./MuroEmpresas";
import { PantallaInicioCrear } from "./PantallaInicioCrear";
import { accionAlCerrarEstudio, estadoDePartida, estadoInicial, recetaDe } from "./estado";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
    expect(div.querySelector(".cr-ejemplo")).not.toBeNull();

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
    act(() => div.querySelector<HTMLButtonElement>(".cr-muro-item.no")?.click());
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
    expect(div.textContent).toContain("app_crear_contesta_publicar");
    const btnFirmar = div.querySelector<HTMLButtonElement>(".cr-firmar-acciones-esc .cr-boton");
    expect(btnFirmar?.disabled).toBe(true);
  });
});
