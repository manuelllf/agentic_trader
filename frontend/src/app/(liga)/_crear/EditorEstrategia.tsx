"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  getCatalogoAmpliado,
  getMercadoAmpliado,
  leerBorrador,
  misEstrategias,
  type Catalogo,
  type ContenidoBorrador,
  type Estrategia,
  type Mercado,
} from "@/lib/liga/api";
import { obtener, useCache } from "@/lib/liga/cache";
import { subirAlPrincipio } from "@/lib/liga/capas";
import { tomarRecetaPortada, type RecetaPortada } from "@/lib/liga/ideaPortada";
import { cargarEdicion, edicionEnCache } from "./cargaEdicion";
import { EsqueletoEdicion } from "./EsqueletoEdicion";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { BarraPestanas, CabeceraApp, ErrorLiga } from "../_ui";
import { CajaPalabras } from "./CajaPalabras";
import { EstudioEstrategia } from "./EstudioEstrategia";
import { PantallaInicioCrear } from "./PantallaInicioCrear";
import { type EntradaEstudio, type EstadoEstudio } from "./estado";
import "../liga/ranking.css";
import "./constructor.css";

const RUTA_ACTUAL = (id?: string) => (id ? `/crear/${id}` : "/crear");

type Carga = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  borrador: { revision: number; contenido: ContenidoBorrador } | null;
  edicion?: { id: string; estado: EstadoEstudio };
  recetaPortada: RecetaPortada | null;
};

/** Crear en espera, solo en aspecto: pregunta y caja reales; estilos, de hueso en tarjetas reales. */
function EsqueletoCrear() {
  const t = useTranslations();
  return (
    <div role="status" aria-live="polite" className="cr-inicio-cuerpo">
      <span className="sr-only">{t("common_cargando")}</span>
      <h1 className="cr-titulo-inicio">{t("app_crear_que_buscas")}</h1>
      <div className="cr-bloque-idea cr-bloque-inicio">
        <div className="cr-inicio-rejilla">
          <div className="cr-inicio-col-caja">
            <CajaPalabras
              valor=""
              alCambiar={() => undefined}
              placeholder={t("app_crear_placeholder")}
              textoBoton={t("app_crear_proponer")}
              alEnviar={() => undefined}
              quedan={null}
              ocupado
            />
            <div className="cr-inicio-acciones">
              <button type="button" className="cr-enlace cr-desde-cero" disabled>
                {t("app_crear_desde_cero")}
              </button>
            </div>
          </div>
          <div className="cr-inicio-col-estilos">
            <div className="cr-estilos-cab">
              <h2 className="cr-h2">{t("app_crear_o_estilo")}</h2>
            </div>
            <div className="cr-carril" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} className="cr-estilo-card idea-estilo">
                  <span className="cr-esq" style={{ width: `${58 - (i % 3) * 8}%`, height: 16 }} />
                  <span className="cr-esq" style={{ width: "38%", height: 13, marginTop: 10 }} />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Punto de entrada de /crear y /crear/[id]: pantalla inicial o Estudio a pantalla completa. */
export function EditorEstrategia({ estrategiaIdInicial, antes, quitadasFuera, colorConocido = false }: {
  estrategiaIdInicial?: string; antes?: ReactNode; quitadasFuera?: string[]; colorConocido?: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const ideaParam = searchParams.get("idea") ?? "";
  const estiloParam = searchParams.get("estilo") ?? "";
  const [estiloUsado, setEstiloUsado] = useState(false);
  const [recetaUsada, setRecetaUsada] = useState(false);
  const recetaLeida = useRef<RecetaPortada | null | undefined>(undefined);
  const { estado } = useSesionRequerida(RUTA_ACTUAL(estrategiaIdInicial));
  const sesionLista = estado !== "cargando";

  const { datos: misLista } = useCache<Estrategia[] | string>(
    !estrategiaIdInicial && estado === "dentro" ? "mis-estrategias" : null,
    misEstrategias,
    120_000,
  );
  const tieneEstrategias = Boolean(estrategiaIdInicial) || (Array.isArray(misLista) && misLista.length > 0);

  const [carga, setCarga] = useState<Carga | null>(() => {
    const lista = estrategiaIdInicial ? edicionEnCache(estrategiaIdInicial) : null;
    return lista && { ...lista, mercado: null, borrador: null, recetaPortada: null };
  });
  const yaCargada = useRef(carga !== null);
  const [errorCatalogo, setErrorCatalogo] = useState<string | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [enEstudio, setEnEstudio] = useState<boolean>(Boolean(estrategiaIdInicial));
  const [entradaEstudio, setEntradaEstudio] = useState<EntradaEstudio | null>(null);
  const [claveEstudio, setClaveEstudio] = useState(0);
  const [avisoInicio, setAvisoInicio] = useState<string | null>(null);
  const [mercado, setMercado] = useState<Mercado | null>(null);

  useEffect(() => {
    if (!sesionLista || estado !== "dentro") return;
    let vivo = true;

    async function cargarTodo() {
      // El mercado es lo más lento (el servidor lo calcula): la pantalla sale sin él y lo recibe después.
      const mercadoPendiente = obtener("mercado-ampliado", getMercadoAmpliado).catch(() => null);
      void mercadoPendiente.then((merc) => {
        if (vivo && merc) setMercado(merc);
      });
      if (estrategiaIdInicial) {
        if (yaCargada.current) return;
        const r = await cargarEdicion(estrategiaIdInicial);
        if (!vivo) return;
        if (typeof r === "string") {
          setErrorCarga(r);
          return;
        }
        yaCargada.current = true;
        setCarga({ ...r, mercado: null, borrador: null, recetaPortada: null });
        return;
      }
      const borradorPendiente = leerBorrador("nueva");
      const cat = await obtener("catalogo-ampliado", getCatalogoAmpliado);
      if (!vivo) return;
      if (typeof cat === "string") {
        setErrorCatalogo(cat);
        return;
      }
      const borradorRes = await borradorPendiente;
      if (!vivo) return;
      if (typeof borradorRes === "string") {
        setErrorCarga(borradorRes);
        return;
      }
      if (recetaLeida.current === undefined) {
        recetaLeida.current = tomarRecetaPortada();
      }
      setCarga({
        catalogo: cat,
        mercado: null,
        borrador: borradorRes,
        recetaPortada: recetaLeida.current,
      });
    }

    void cargarTodo();
    return () => {
      vivo = false;
    };
  }, [sesionLista, estado, estrategiaIdInicial]);

  const titulo = estrategiaIdInicial ? t("builder_edit_title") : t("builder_new_title");

  if (errorCatalogo) {
    return (
      <main className="scroll lv-pagina cr">
        <CabeceraApp titulo={titulo} />
        <ErrorLiga
          titulo={t("builder_catalog_error")}
          mensaje={errorCatalogo}
          accion={{ texto: t("builder_retry"), onClick: () => window.location.reload() }}
        />
        <BarraPestanas />
      </main>
    );
  }

  if (errorCarga) {
    return (
      <main className="scroll lv-pagina cr">
        <CabeceraApp titulo={titulo} />
        <ErrorLiga
          titulo={t("builder_open_error")}
          mensaje={errorCarga}
          accion={{ texto: t("builder_back_to_mine"), onClick: () => router.push("/mias") }}
        />
        <BarraPestanas />
      </main>
    );
  }

  if (!sesionLista || estado !== "dentro" || !carga) {
    if (estrategiaIdInicial) return <EsqueletoEdicion conColor={colorConocido} />;
    return (
      <main className="scroll lv-pagina cr cr-inicio" aria-busy="true">
        <CabeceraApp titulo={titulo} comoTitulo="p" />
        <EsqueletoCrear />
        <BarraPestanas />
      </main>
    );
  }

  function refrescarCatalogo(fresco: Catalogo) {
    setCarga((prev) => (prev ? { ...prev, catalogo: fresco } : prev));
  }

  if (enEstudio || carga.edicion) {
    return (
      <EstudioEstrategia
        key={carga.edicion ? carga.edicion.id : `estudio-${claveEstudio}`}
        catalogo={carga.catalogo}
        mercado={mercado}
        inicial={carga.borrador}
        entrada={entradaEstudio}
        edicion={carga.edicion}
        antes={antes}
        quitadasFuera={quitadasFuera}
        alRefrescarCatalogo={refrescarCatalogo}
        alVolverInicio={(textoAviso) => {
          setEnEstudio(false);
          setEntradaEstudio(null);
          if (textoAviso) setAvisoInicio(textoAviso);
          // Refresca el borrador al volver por si se guardó algo en el estudio.
          void leerBorrador("nueva").then((b) => {
            if (b !== null && typeof b !== "string") {
              setCarga((prev) => (prev ? { ...prev, borrador: b } : prev));
            } else if (b === null) {
              setCarga((prev) => (prev ? { ...prev, borrador: null } : prev));
            }
          });
        }}
      />
    );
  }

  return (
    <PantallaInicioCrear
      catalogo={carga.catalogo}
      mercado={mercado}
      borrador={carga.borrador}
      ideaInicial={ideaParam || carga.recetaPortada?.idea || ""}
      estiloInicial={estiloUsado ? "" : estiloParam}
      recetaInicial={recetaUsada ? null : carga.recetaPortada}
      tieneEstrategias={tieneEstrategias}
      avisoExterno={avisoInicio}
      alLimpiarAviso={() => setAvisoInicio(null)}
      alRefrescarCatalogo={refrescarCatalogo}
      alAbrirEstudio={(entrada) => {
        setEstiloUsado(true);
        setRecetaUsada(true);
        setEntradaEstudio(entrada);
        setClaveEstudio((n) => n + 1);
        setEnEstudio(true);
        subirAlPrincipio();
      }}
    />
  );
}
