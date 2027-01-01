"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import {
  previsualizarSeleccion,
  type Catalogo,
  type ContenidoBorrador,
  type EstiloCatalogo,
  type Mercado,
  type PreviewSeleccion,
  type RecetaEntrada,
} from "@/lib/liga/api";
import type { RecetaPortada } from "@/lib/liga/ideaPortada";
import { BarraPestanas, CabeceraApp } from "../_ui";
import { CajaPalabras } from "./CajaPalabras";
import { FraseMarcada } from "./FraseMarcada";
import { HojaAyudaEstudio } from "./HojaAyudaEstudio";
import { HojaEstilo } from "./HojaEstilo";
import { ListaPropuesta } from "./ListaPropuesta";
import { PasosComprobacion } from "./PasosComprobacion";
import { PESO_PREGUNTA, ajustarNEmpresas, pesosIniciales } from "./cartera";
import type { EntradaEstudio } from "./estado";
import { guardarGuia, leerGuia, marcarPaso, omitirGuia, type EstadoGuia, type PasoGuia } from "./guia";
import { AvisoCrear, IconoInfo } from "./piezas";
import { cifra } from "./reglaTexto";
import { usePropuesta } from "./usePropuesta";

type Props = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  borrador: { revision: number; contenido: ContenidoBorrador } | null;
  ideaInicial: string;
  // Estilo que llega por enlace (?estilo=clave): abre su estudio sin pasar por el carril.
  estiloInicial?: string;
  // Receta que llega desde la portada: tiene prioridad sobre ?estilo= y se consume una sola vez.
  recetaInicial?: RecetaPortada | null;
  tieneEstrategias: boolean;
  avisoExterno: string | null;
  alLimpiarAviso: () => void;
  alRefrescarCatalogo: (fresco: Catalogo) => void;
  alAbrirEstudio: (entrada: EntradaEstudio | null) => void;
};

/** Pantalla inicial de Crear (como PantallaCrear de la app): frase, estilos en rejilla o empezar de cero. */
export function PantallaInicioCrear({
  catalogo,
  mercado,
  borrador,
  ideaInicial,
  estiloInicial,
  recetaInicial,
  tieneEstrategias,
  avisoExterno,
  alLimpiarAviso,
  alRefrescarCatalogo,
  alAbrirEstudio,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";

  const [ideaEditada, setIdeaEditada] = useState<string | null>(null);
  const [estiloAbierto, setEstiloAbierto] = useState<string | null>(null);
  const [verAyuda, setVerAyuda] = useState(false);
  const [previaMapa, setPreviaMapa] = useState(() => new Map<string, PreviewSeleccion>());
  const [guia, setGuia] = useState<EstadoGuia>(() => leerGuia());
  const guiaActiva = !tieneEstrategias && !guia.omitida;

  useEffect(() => {
    if (!tieneEstrategias) return;
    const actual = leerGuia();
    const siguiente = omitirGuia(actual);
    if (siguiente !== actual) guardarGuia(siguiente);
  }, [tieneEstrategias]);

  function guardarEstadoGuia(siguiente: EstadoGuia) {
    setGuia(siguiente);
    guardarGuia(siguiente);
  }

  function completarPaso(paso: PasoGuia) {
    if (!guiaActiva) return;
    const siguiente = marcarPaso(guia, paso);
    if (siguiente !== guia) guardarEstadoGuia(siguiente);
  }

  const { propuesta, pensando, quedan, error, proponer, cancelar, alternar, limpiarError } = usePropuesta(
    catalogo,
    undefined,
    alRefrescarCatalogo,
  );

  const ideaBase = ideaInicial.trim() ? ideaInicial : (borrador?.contenido.idea ?? "");
  const idea = ideaEditada ?? ideaBase;
  const activas = propuesta ? propuesta.items.filter((i) => i.activa) : [];

  const recetaPrevia: RecetaEntrada | null = propuesta && activas.length > 0
    ? {
        reglas: activas.map((a) => ({ clave: a.clave, params: a.params })),
        excluidas: [],
        pesos: pesosIniciales(catalogo),
        n_empresas: catalogo.n_empresas.includes(5) ? 5 : (catalogo.n_empresas[0] ?? 5),
        reparto: catalogo.repartos[0] ?? "igual",
        max_por_sector: 0,
        idea: idea.trim() || null,
      }
    : null;
  const clavePrevia = recetaPrevia ? JSON.stringify(recetaPrevia) : "";
  const previaCacheada = clavePrevia ? (previaMapa.get(clavePrevia) ?? null) : null;

  useEffect(() => {
    if (!clavePrevia || previaCacheada) return;
    const body = JSON.parse(clavePrevia) as RecetaEntrada;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      void previsualizarSeleccion(body, ctrl.signal)
        .then((r) => {
          if (ctrl.signal.aborted || typeof r === "string") return;
          setPreviaMapa((prev) => {
            const sig = new Map(prev);
            sig.set(clavePrevia, r);
            return sig;
          });
        })
        .catch(() => {});
    }, 220);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [clavePrevia, previaCacheada]);

  const cumplenHoy = activas.length === 0
    ? (mercado?.n ?? null)
    : (previaCacheada?.cumplen_reglas
      ?? (activas.length === (propuesta?.items.length ?? 0) ? (propuesta?.cumplen ?? null) : null));

  function abrirConPropuesta() {
    if (activas.length === 0) return;
    completarPaso("paso_ejemplo");
    const reglas = activas.map((a) => ({ clave: a.clave, params: a.params }));
    const nBase = catalogo.n_empresas.includes(5) ? 5 : (catalogo.n_empresas[0] ?? 5);
    alAbrirEstudio({
      idea: idea.trim(),
      reglas,
      n_empresas: ajustarNEmpresas(nBase, reglas, catalogo.reglas),
      nombres: propuesta?.nombres,
    });
    cancelar();
    setIdeaEditada("");
  }

  function entradaDeEstilo(estilo: EstiloCatalogo): EntradaEstudio {
    return {
      idea: "",
      reglas: estilo.reglas,
      pesos: { ...pesosIniciales(catalogo), ...estilo.pesos, [PESO_PREGUNTA]: 0 },
      n_empresas: estilo.n_empresas,
      reparto: estilo.reparto,
      max_por_sector: estilo.max_por_sector,
    };
  }

  function abrirConEstilo(estilo: EstiloCatalogo) {
    completarPaso("paso_ejemplo");
    alAbrirEstudio(entradaDeEstilo(estilo));
  }

  function abrirDeCero() {
    completarPaso("paso_ejemplo");
    alAbrirEstudio({ idea: "", reglas: [], desdeCero: true });
  }

  useEffect(() => {
    const marcarEjemplo = () => {
      if (tieneEstrategias) return;
      const actual = leerGuia();
      if (!actual.omitida) {
        const siguiente = marcarPaso(actual, "paso_ejemplo");
        if (siguiente !== actual) guardarGuia(siguiente);
      }
    };
    if (recetaInicial) {
      const clavesCatalogo = new Set(catalogo.reglas.map((r) => r.clave));
      const reglasValidas = recetaInicial.reglas.filter((r) => clavesCatalogo.has(r.clave));
      if (reglasValidas.length > 0) {
        marcarEjemplo();
        const pesos = { ...pesosIniciales(catalogo) };
        for (const k of catalogo.pesos.claves) {
          const v = recetaInicial.pesos[k];
          if (typeof v === "number" && Number.isFinite(v)) pesos[k] = v;
        }
        const nEmpresas = catalogo.n_empresas.includes(recetaInicial.n_empresas)
          ? recetaInicial.n_empresas
          : (catalogo.n_empresas.includes(5) ? 5 : (catalogo.n_empresas[0] ?? 5));
        const reparto = catalogo.repartos.includes(recetaInicial.reparto)
          ? recetaInicial.reparto
          : (catalogo.repartos[0] ?? "igual");
        const maxPorSector = Math.max(0, Math.min(catalogo.max_por_sector, recetaInicial.max_por_sector));
        alAbrirEstudio({
          idea: recetaInicial.idea,
          reglas: reglasValidas,
          pesos,
          n_empresas: nEmpresas,
          reparto,
          max_por_sector: maxPorSector,
        });
      }
      return;
    }
    const pedido = catalogo.estilos.find((e) => e.clave === estiloInicial);
    if (!pedido) return;
    marcarEjemplo();
    alAbrirEstudio(entradaDeEstilo(pedido));
    // Solo al montar: volver desde el estudio no debe reabrirlo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const elegido = catalogo.estilos.find((e) => e.clave === estiloAbierto);
  const hayBorradorConReglas = (borrador?.contenido.receta.reglas.length ?? 0) > 0;
  const placeholderIdea = !tieneEstrategias ? t("app_crear_ejemplo_texto") : t("app_crear_placeholder");

  return (
    <main className="scroll lv-pagina cr cr-inicio">
      <CabeceraApp
        grande
        titulo={t("builder_new_title")}
        comoTitulo="p"
        derecha={
          <button
            type="button"
            className="cab-icono"
            aria-label={t("builder_ayuda_paso_aria")}
            aria-haspopup="dialog"
            onClick={() => setVerAyuda(true)}
          >
            <IconoInfo />
          </button>
        }
      />

      <div className="cr-inicio-cuerpo">
        <h1 className="cr-titulo-inicio">{t("app_crear_que_buscas")}</h1>

        {pensando ? (
          <div className="cr-bloque-idea cr-fundido">
            <FraseMarcada frase={idea} />
            <button type="button" className="cr-enlace cr-accion-texto" onClick={cancelar}>
              {t("app_crear_cancelar")}
            </button>
            <PasosComprobacion pasos={pensando.pasos} indiceActivo={pensando.indice} itemsVisibles={pensando.visibles} />
          </div>
        ) : propuesta ? (
          <section className="cr-bloque-idea cr-fundido" aria-label={t("builder_idea_interpretation")}>
            <FraseMarcada frase={idea} fragmentos={activas.map((i) => i.fragmento)} />
            <button type="button" className="cr-enlace cr-accion-texto" onClick={cancelar}>
              {t("app_crear_cambiar_frase")}
            </button>

            <h2 className="cr-h2 cr-prop-titulo">
              {t(propuesta.items.length > 0 ? "app_crear_te_proponemos" : "app_crear_sin_reglas_propuestas")}
            </h2>

            <ListaPropuesta
              items={propuesta.items}
              sinAplicar={propuesta.sinAplicar}
              catalogo={catalogo}
              alAlternar={alternar}
            />

            {propuesta.items.length > 0 ? (
              <div className="cr-prop-pie">
                {activas.length > 0 && cumplenHoy === 0 ? (
                  <p className="cr-prop-cumplen">
                    <b>{t("app_crear_ninguna_todo")}</b> {t("app_crear_desmarca_una")}
                  </p>
                ) : cumplenHoy !== null ? (
                  <p className="cr-prop-cumplen">
                    <b className="cr-prop-cifra num">{cifra(cumplenHoy, locale)}</b>{" "}
                    {t("app_crear_cumplen_hoy", { count: cumplenHoy })}
                  </p>
                ) : null}

                <button
                  type="button"
                  className="cr-boton cr-pastilla"
                  disabled={activas.length === 0}
                  onClick={abrirConPropuesta}
                >
                  {activas.length === 0
                    ? t("app_crear_elige_una")
                    : t("app_crear_usar_reglas", { count: activas.length })}
                </button>
              </div>
            ) : (
              <div className="cr-prop-pie">
                <button type="button" className="cr-boton cr-pastilla" onClick={cancelar}>
                  {t("app_crear_probar_otra")}
                </button>
              </div>
            )}
          </section>
        ) : (
          <div className="cr-bloque-idea cr-bloque-inicio">
            <div className="cr-inicio-rejilla">
              <div className="cr-inicio-col-caja">
                <CajaPalabras
                  id="idea-frase"
                  valor={idea}
                  alCambiar={(v) => {
                    setIdeaEditada(v);
                    limpiarError();
                  }}
                  placeholder={placeholderIdea}
                  textoBoton={t("app_crear_proponer")}
                  alEnviar={() => void proponer(idea)}
                  quedan={quedan}
                />

                {error && <p className="cr-error-inline" role="alert">{error}</p>}

                <div className="cr-inicio-acciones">
                  <button type="button" className="cr-enlace cr-desde-cero" onClick={abrirDeCero}>
                    {t("app_crear_desde_cero")}
                  </button>
                  {hayBorradorConReglas && (
                    <button
                      type="button"
                      className="cr-enlace cr-desde-cero"
                      onClick={() => {
                        completarPaso("paso_ejemplo");
                        alAbrirEstudio(null);
                      }}
                    >
                      {t("app_crear_seguir_borrador")}
                    </button>
                  )}
                </div>
              </div>

              <div className="cr-inicio-col-estilos">
                <div className="cr-estilos-cab">
                  <h2 className="cr-h2">{t("app_crear_o_estilo")}</h2>
                </div>

                <div className="cr-carril">
                  {catalogo.estilos.map((e) => {
                    const n = mercado?.estilos[e.clave]?.pasan;
                    return (
                      <button
                        type="button"
                        key={e.clave}
                        className="cr-estilo-card idea-estilo"
                        aria-haspopup="dialog"
                        onClick={() => setEstiloAbierto(e.clave)}
                      >
                        <b className="cr-estilo-titulo">{t(`builder_style_${e.clave}_titulo`)}</b>
                        <span className="cr-estilo-num num idea-recuento">
                          {n !== undefined ? `${cifra(n, locale)} ${t("app_crear_estilo_empresas")}` : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <HojaEstilo
        estilo={elegido}
        catalogo={catalogo}
        mercado={mercado}
        alEmpezar={abrirConEstilo}
        alCerrar={() => setEstiloAbierto(null)}
      />
      <HojaAyudaEstudio abierta={verAyuda} alCerrar={() => setVerAyuda(false)} />
      {avisoExterno && <AvisoCrear texto={avisoExterno} onFin={alLimpiarAviso} />}
      <BarraPestanas />
    </main>
  );
}
