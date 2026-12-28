"use client";

// La API proyecta la ficha según permisos; la interfaz nunca reconstruye una receta privada.
// En móvil y tablet calca PantallaFicha de la app; en escritorio reparte resumen y gráfico a la izquierda y tablas a la derecha.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { BarraPestanas, escudoCasa } from "../../_ui";
import { Hoja } from "../../_ui/Hoja";
import { useMedia } from "../../_ui/useMedia";
import { SegmentoLiga } from "../../liga/SegmentoLiga";
import { tinteEscudo } from "../../_crear/cartera";
import {
  copiarEstrategia,
  getCatalogoAmpliado,
  getFicha,
  miVentana,
  reportar,
  type Catalogo,
  type Ficha,
  type Ventana,
} from "@/lib/liga/api";
import { invalidar, useCache } from "@/lib/liga/cache";
import { useSesionRequerida } from "../../_sesion/SesionContext";
import { getSeguimiento, marcarSeguimientos, type SeguimientoEstrategia } from "@/lib/liga/seguimiento";
import { CabeceraFicha } from "./CabeceraFicha";
import { CabezaFicha } from "./CabezaFicha";
import { CarteraFicha } from "./CarteraFicha";
import { MetodologiaFicha } from "./MetodologiaFicha";
import { BloqueJornadasFicha, BloqueMetricasFicha, ResultadosFicha } from "./ResultadosFicha";
import { GraficaRendimiento } from "../../_ui/GraficaRendimiento";
import { useDiaFicha } from "../../_ui/useDiaFicha";
import { ventana, type Periodo, type PuntoSerie } from "@/lib/liga/grafica";
import { HojaCompartir } from "./HojaCompartir";
import { PorQueFicha } from "./PorQueFicha";
import { puedeCompartirFicha } from "./tarjetaDatos";
import "../../liga/ranking.css";
import "./ficha.css";

type VistaMovil = "cartera" | "metodo" | "resultados";
type VistaEscritorio = "resumen" | "metodo";

const MOTIVOS_REPORTE = [
  "app_ficha_motivo_ofensivo",
  "app_ficha_motivo_suplantacion",
  "app_ficha_motivo_spam",
  "app_ficha_motivo_otro",
] as const;

/** Esqueleto con la forma de la ficha: cabeza, cifra, segmentado y cuatro filas. */
function EsqueletoFicha() {
  const t = useTranslations();
  return (
    <div role="status" aria-label={t("common_cargando")} className="fi-esq-bloque">
      <div className="fi-cabeza">
        <span className="fi-esq" style={{ width: 40, height: 40, borderRadius: 12 }} />
        <div>
          <span className="fi-esq" style={{ width: "68%", height: 28 }} />
          <span className="fi-esq" style={{ width: "36%", height: 14, marginTop: 8 }} />
        </div>
      </div>
      <span className="fi-esq" style={{ width: "54%", height: 48, marginTop: 14, borderRadius: 10 }} />
      <span className="fi-esq" style={{ height: 40, marginTop: 18, borderRadius: 20 }} />
      <div className="fi-esq-lista" aria-hidden="true">
        {[56, 48, 64, 42].map((ancho) => (
          <div className="fi-emp-fila sep" key={ancho}>
            <div className="fi-emp-izq">
              <span className="fi-esq" style={{ width: `${ancho}%`, height: 17 }} />
              <span className="fi-esq" style={{ width: 130, height: 13, marginTop: 7 }} />
            </div>
            <span className="fi-esq" style={{ width: 70, height: 34, borderRadius: 9 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function leerParamInicial(clave: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(clave);
}

export function FichaContenido({ id, variante = "pagina", alCerrar }: { id: string; variante?: "pagina" | "columna"; alCerrar?: () => void }) {
  const t = useTranslations();
  const router = useRouter();
  const escritorioVista = useMedia("(min-width: 1024px)");
  const esColumna = variante === "columna";
  const escritorio = escritorioVista && !esColumna;
  const { estado } = useSesionRequerida(`/ficha/${id}`);
  const sesionLista = estado !== "cargando";

  const { datos: catalogo } = useCache<Catalogo | string>("catalogo-ampliado", getCatalogoAmpliado, 300_000);
  // La caché por estrategia impide que una respuesta anterior sustituya la ficha actual.
  const { datos: ficha, cargando: cargandoFicha, refrescar: refrescarFicha } = useCache<Ficha | string>(
    sesionLista && estado === "dentro" ? `ficha:${id}` : null,
    () => getFicha(id),
    120_000,
  );
  const lista = typeof ficha === "object" && ficha ? ficha : null;

  const { datos: seguimientos } = useCache<SeguimientoEstrategia[] | string>(
    lista?.es_dueno ? `seguimiento:${id}` : null,
    getSeguimiento,
  );
  const { datos: ventanas } = useCache<Ventana[] | string>(
    lista?.es_dueno ? "ventana" : null,
    miVentana,
  );

  const seguimiento = Array.isArray(seguimientos)
    ? seguimientos.find((s) => s.estrategia_id === id)
    : undefined;
  const ventanaActiva = Array.isArray(ventanas)
    ? ventanas.find((v) => v.estrategia_id === id)
    : undefined;
  const cierreVentana = ventanaActiva?.fase === "cambios" ? ventanaActiva.cierra : null;

  // Lo que entró desde tu última revisión se fija una vez por revisión, durante el render.
  const [nuevas, setNuevas] = useState<string[]>([]);
  const revisada = useRef("");
  const claveRevision = seguimiento
    ? `${seguimiento.ultima_inscripcion_id}:${seguimiento.ultimo_resultado_inscripcion_id}`
    : null;
  const [revisionVista, setRevisionVista] = useState<string | null>(null);
  if (seguimiento && claveRevision !== revisionVista) {
    setRevisionVista(claveRevision);
    if (!seguimiento.primera_revision) setNuevas(seguimiento.cambio_desde_revision?.entradas ?? []);
  }
  useEffect(() => {
    if (!seguimiento || !claveRevision) return;
    if (revisada.current === claveRevision) return;
    revisada.current = claveRevision;
    void marcarSeguimientos([{
      estrategia_id: seguimiento.estrategia_id,
      inscripcion_id: seguimiento.ultima_inscripcion_id,
      resultado_inscripcion_id: seguimiento.ultimo_resultado_inscripcion_id,
    }]).then((r) => {
      if (typeof r !== "string") invalidar("seguimiento");
    });
  }, [seguimiento, claveRevision]);

  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null);
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [periodo, setPeriodo] = useState<Periodo>("total");
  const serie = useMemo<PuntoSerie[]>(() => lista?.rendimiento?.serie ?? [], [lista]);
  const hayHistorial = serie.length >= 2;
  const diaHook = useDiaFicha(id, hayHistorial && periodo === "dia");
  const puntosBase = useMemo(
    () => (periodo === "dia" ? (diaHook.serie ?? []) : ventana(serie, periodo)),
    [periodo, diaHook.serie, serie],
  );
  const [ultimaVista, setUltimaVista] = useState<{ id: string; puntos: PuntoSerie[] } | null>(null);
  const cargandoGrafica = periodo === "dia" && hayHistorial && diaHook.error === null && !diaHook.serie;
  const puntosListos = puntosBase.length >= 2 ? puntosBase : null;
  if (puntosListos && (ultimaVista?.id !== id || ultimaVista.puntos !== puntosListos)) {
    setUltimaVista({ id, puntos: puntosListos });
  }
  const puntosMostrados = puntosListos
    ?? (cargandoGrafica && ultimaVista?.id === id ? ultimaVista.puntos : []);
  const ultimoP = puntosMostrados[puntosMostrados.length - 1];
  const cifraPeriodo = puntosMostrados.length >= 2 && ultimoP
    ? { dif: ultimoP.estrategia - ultimoP.sp500, propio: ultimoP.estrategia, sp: ultimoP.sp500 } : null;
  const [vista, setVista] = useState<VistaMovil>("cartera");
  const [vistaEscritorio, setVistaEscritorio] = useState<VistaEscritorio>("resumen");
  const [compartirAbierto, setCompartirAbierto] = useState(() => leerParamInicial("compartir") === "1");
  const [motivosAbiertos, setMotivosAbiertos] = useState(false);
  const [empresaInicial] = useState<string | null>(() => leerParamInicial("empresa"));

  async function alCopiar() {
    setOcupado(true);
    setAviso(null);
    const r = await copiarEstrategia(id);
    setOcupado(false);
    if (typeof r === "string") {
      setAviso({ texto: r, error: true });
      return;
    }
    router.push(`/crear/${r.id}`);
  }

  async function enviarReporte(motivo: string) {
    setMotivosAbiertos(false);
    setOcupado(true);
    const r = await reportar("estrategia", id, motivo);
    setOcupado(false);
    setAviso(
      typeof r === "string"
        ? { texto: r, error: true }
        : { texto: t("app_ficha_reportada_gracias"), error: false },
    );
  }

  const puedeCopiar = !!lista && !lista.es_dueno && !lista.casa && !!lista.receta
    && ["apuntada", "jugando"].includes(lista.estado);
  const puedeCompartir = !!lista && puedeCompartirFicha(lista);
  const catalogoObj = typeof catalogo === "object" && catalogo ? catalogo : null;
  const colorHalo = lista
    ? (lista.casa ? escudoCasa(lista.casa).color1 : tinteEscudo(lista.escudo))
    : null;

  // Solo el dueño puede preguntar por sus reglas.
  const enCartera = lista?.rendimiento?.evidencia?.posiciones ?? lista?.posiciones ?? [];
  const buscador = lista?.es_dueno && !lista.casa && lista.receta ? (
    <PorQueFicha
      key={lista.id}
      id={lista.id}
      pesos={new Map(enCartera.map((p) => [p.ticker, Number(p.peso ?? 0)]))}
      nombres={new Map(lista.posiciones.flatMap((p) => (p.nombre ? [[p.ticker, p.nombre]] : [])))}
    />
  ) : null;

  const cuerpo = (
    <>

      {lista ? (
        <CabeceraFicha
          nombre={lista.nombre}
          idEstrategia={lista.id}
          esDueno={lista.es_dueno}
          puedeCopiar={puedeCopiar}
          ocupado={ocupado}
          onCopiar={alCopiar}
          onReportar={() => setMotivosAbiertos(true)}
          onCompartir={puedeCompartir ? () => setCompartirAbierto(true) : undefined}
          alCerrar={alCerrar}
        />
      ) : (
        <CabeceraFicha
          nombre=""
          idEstrategia={id}
          esDueno={false}
          puedeCopiar={false}
          ocupado
          sinAcciones
          onCopiar={() => undefined}
          onReportar={() => undefined}
        />
      )}

      {cargandoFicha || (!ficha && sesionLista && estado === "dentro") ? (
        <EsqueletoFicha />
      ) : typeof ficha === "string" ? (
        <div className="fi-privado fi-error-bloque" role="alert">
          <h2 className="fi-h2">{t("ficha_error_t")}</h2>
          <p>{ficha || t("ficha_error")}</p>
          <button type="button" className="fi-boton pri" onClick={refrescarFicha}>
            {t("strategies_retry")}
          </button>
        </div>
      ) : lista ? (
        escritorio ? (
          <div className="fi-llega fi-desk">
            <aside className="fi-desk-izq">
              <div className="fi-desk-izq-contenido">
                <CabezaFicha ficha={lista} cifra={cifraPeriodo} />
                <GraficaRendimiento
                  serie={serie}
                  serieDia={periodo === "dia" ? puntosMostrados : undefined}
                  locale={locale}
                  periodo={periodo}
                  onPeriodo={setPeriodo}
                  alto={264}
                  puntosFinales
                  cargando={periodo === "dia" && cargandoGrafica}
                  error={periodo === "dia" ? diaHook.error : null}
                  onReintentar={diaHook.reintentar}
                />
              </div>
            </aside>

            <section className="fi-desk-der">
              <div className="fi-tarjeta">
              <SegmentoLiga
                className="fi-seg-app fi-seg-desk"
                etiquetaGrupo={t("strategies_detail_tabs")}
                valor={vistaEscritorio}
                onChange={setVistaEscritorio}
                opciones={[
                  { valor: "resumen", etiqueta: t("app_ficha_cartera_y_resultados") },
                  { valor: "metodo", etiqueta: t("app_ficha_metodologia") },
                ]}
              />

              {vistaEscritorio === "resumen" ? (
                <div className="fi-desk-pila">
                  <CarteraFicha
                    ficha={lista}
                    nuevas={nuevas}
                    cierreVentana={cierreVentana}
                    escritorio
                    tickerInicial={empresaInicial}
                  />
                  {buscador}
                  <BloqueMetricasFicha ficha={lista} />
                  <BloqueJornadasFicha ficha={lista} escritorio />
                </div>
              ) : (
                <MetodologiaFicha
                  ficha={lista}
                  catalogo={catalogoObj}
                  puedeCopiar={puedeCopiar}
                  ocupado={ocupado}
                  onCopiar={alCopiar}
                />
              )}
              {aviso && (
                <p className={`fi-aviso${aviso.error ? " error" : ""}`} role={aviso.error ? "alert" : "status"}>
                  {aviso.texto}
                </p>
              )}
              </div>
            </section>
          </div>
        ) : (
          <div className="fi-llega fi-movil">
            <CabezaFicha ficha={lista} cifra={cifraPeriodo} />
            <div className="fi-graf-zona">
              <GraficaRendimiento
                serie={serie}
                serieDia={periodo === "dia" ? puntosMostrados : undefined}
                locale={locale}
                periodo={periodo}
                onPeriodo={setPeriodo}
                alto={escritorioVista ? 264 : 176}
                puntosFinales={escritorioVista}
                cargando={periodo === "dia" && cargandoGrafica}
                error={periodo === "dia" ? diaHook.error : null}
                onReintentar={diaHook.reintentar}
              />
            </div>
            <div className="fi-tarjeta">
            <SegmentoLiga
              className="fi-seg-app"
              etiquetaGrupo={t("strategies_detail_tabs")}
              valor={vista}
              onChange={setVista}
              opciones={[
                { valor: "cartera", etiqueta: t("app_ficha_cartera") },
                { valor: "metodo", etiqueta: t("app_ficha_metodologia") },
                { valor: "resultados", etiqueta: t("app_ficha_resultados") },
              ]}
            />
            {vista === "cartera" && (
              <CarteraFicha
                ficha={lista}
                nuevas={nuevas}
                cierreVentana={cierreVentana}
                tickerInicial={empresaInicial}
              />
            )}
            {vista === "cartera" && buscador}
            {vista === "metodo" && (
              <MetodologiaFicha
                ficha={lista}
                catalogo={catalogoObj}
                puedeCopiar={puedeCopiar}
                ocupado={ocupado}
                onCopiar={alCopiar}
              />
            )}
            {vista === "resultados" && <ResultadosFicha ficha={lista} />}
            {aviso && (
              <p className={`fi-aviso${aviso.error ? " error" : ""}`} role={aviso.error ? "alert" : "status"}>
                {aviso.texto}
              </p>
            )}
            </div>
          </div>
        )
      ) : null}

      {lista && puedeCompartir && (
        <HojaCompartir ficha={lista} abierta={compartirAbierto} onCerrar={() => setCompartirAbierto(false)} />
      )}

      <Hoja
        abierta={motivosAbiertos}
        titulo={t("app_ficha_reportar_pregunta")}
        accion={t("app_mias_menu_cancelar")}
        onCerrar={() => setMotivosAbiertos(false)}
      >
        <div className="fi-hoja-lista">
          {MOTIVOS_REPORTE.map((clave) => (
            <button
              key={clave}
              type="button"
              className="fi-hoja-opcion"
              disabled={ocupado}
              onClick={() => void enviarReporte(t(clave))}
            >
              {t(clave)}
            </button>
          ))}
        </div>
      </Hoja>
    </>
  );

  if (esColumna) {
    return (
      <div className="fi fi-col" data-casa-fi={lista?.casa ?? undefined}>
        {cuerpo}
      </div>
    );
  }
  return (
    <main className="scroll lv-pagina fi" data-casa-fi={lista?.casa ?? undefined}>
      {colorHalo && !escritorioVista && (
        <div className="fi-halo" style={{ "--fi-halo": colorHalo } as React.CSSProperties} aria-hidden="true" />
      )}
      {cuerpo}
      <BarraPestanas />
    </main>
  );
}
