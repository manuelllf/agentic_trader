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
import { invalidar, useCache, useCacheLectura } from "@/lib/liga/cache";
import { cifraDesdeSemilla, claveSemilla, fichaDesdeSemilla, type SemillaFicha } from "@/lib/liga/ficha";
import { useSesionRequerida } from "../../_sesion/SesionContext";
import { getSeguimiento, marcarSeguimientos, type SeguimientoEstrategia } from "@/lib/liga/seguimiento";
import { CabeceraFicha } from "./CabeceraFicha";
import { CabezaFicha } from "./CabezaFicha";
import { CarteraFicha } from "./CarteraFicha";
import { MetodologiaFicha } from "./MetodologiaFicha";
import { BloqueJornadasFicha, BloqueMetricasFicha, ResultadosFicha } from "./ResultadosFicha";
import { GraficaEsqueleto, HuesoLin, useLlegada } from "../../_ui/Esqueleto";
import { GraficaRendimiento, SelectorPeriodos } from "../../_ui/GraficaRendimiento";
import { useDiaFicha } from "../../_ui/useDiaFicha";
import { serieDeJornadas, ventana, type Periodo, type PuntoSerie } from "@/lib/liga/grafica";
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

/** Filas de cartera en espera, bajo el rótulo de dato que encabeza la lista real. */
function EsqueletoFilasCartera() {
  return (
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
  );
}

/** Pestañas reales y filas en espera de la cartera: la caja es la misma que con datos. */
function EsqueletoCartera({ vista, alCambiarVista }: { vista: VistaMovil; alCambiarVista: (v: VistaMovil) => void }) {
  const t = useTranslations();
  return (
    <>
      <SegmentoLiga
        className="fi-seg-app"
        etiquetaGrupo={t("strategies_detail_tabs")}
        valor={vista}
        onChange={alCambiarVista}
        opciones={[
          { valor: "cartera", etiqueta: t("app_ficha_cartera") },
          { valor: "metodo", etiqueta: t("app_ficha_metodologia") },
          { valor: "resultados", etiqueta: t("app_ficha_resultados") },
        ]}
      />
      <div aria-hidden="true">
        <p className="fi-lista-cab"><span className="fi-cab-fijo">{t("app_ficha_dato_peso")}</span></p>
        <EsqueletoFilasCartera />
      </div>
    </>
  );
}

/** Esqueleto sin semilla: nada se sabe aún, solo la forma y las pestañas. */
function EsqueletoFicha({ vista, alCambiarVista, periodo, alCambiarPeriodo, escritorio }: {
  vista: VistaMovil; alCambiarVista: (v: VistaMovil) => void;
  periodo: Periodo; alCambiarPeriodo: (p: Periodo) => void; escritorio: boolean;
}) {
  const t = useTranslations();
  const selector = <SelectorPeriodos valor={periodo} onElegir={alCambiarPeriodo} />;
  const cabeza = (
    <>
      <div className="fi-cabeza">
        <span className="fi-esq" style={{ width: 40, height: 40, borderRadius: 12 }} />
        <div>
          <span className="fi-esq" style={{ width: "68%", height: 28 }} />
          <span className="fi-esq" style={{ width: "36%", height: 14, marginTop: 8 }} />
        </div>
      </div>
      <span className="fi-esq" style={{ width: "54%", height: 48, marginTop: 14, borderRadius: 10 }} />
      <span className="fi-esq" style={{ width: "38%", height: 16, marginTop: 12 }} />
      <div className="fi-leyenda num" aria-hidden="true">
        <span className="fi-ley-item">
          <i className="fi-ley-punto propia" aria-hidden="true" />
          <HuesoLin ancho={90} alto={12} /><HuesoLin ancho={57} alto={12} />
        </span>
        <span className="fi-ley-item">
          <i className="fi-ley-punto sp" aria-hidden="true" />
          {t("app_ficha_sp_col")}<HuesoLin ancho={57} alto={12} />
        </span>
      </div>
    </>
  );
  if (escritorio) {
    return (
      <div role="status" aria-label={t("common_cargando")} className="fi-esq-bloque">
        <div className="fi-desk">
          <aside className="fi-desk-izq">
            <div className="fi-desk-izq-contenido">
              {cabeza}
              <GraficaEsqueleto alto={264} selector={selector} />
            </div>
          </aside>
          <section className="fi-desk-der">
            <div className="fi-tarjeta">
              <SegmentoLiga
                className="fi-seg-app fi-seg-desk"
                etiquetaGrupo={t("strategies_detail_tabs")}
                valor="resumen"
                onChange={() => undefined}
                opciones={[
                  { valor: "resumen", etiqueta: t("app_ficha_cartera_y_resultados") },
                  { valor: "metodo", etiqueta: t("app_ficha_metodologia") },
                ]}
              />
              <EsqueletoFilasCartera />
            </div>
          </section>
        </div>
      </div>
    );
  }
  return (
    <div role="status" aria-label={t("common_cargando")} className="fi-esq-bloque">
      <div className="fi-cabeza-bloque">{cabeza}</div>
      <div className="fi-graf-zona">
        <GraficaEsqueleto alto={176} selector={selector} />
      </div>
      <div className="fi-tarjeta">
        <EsqueletoCartera vista={vista} alCambiarVista={alCambiarVista} />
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
  // Con semilla de la fila tocada se pinta el encabezado al instante; la ficha real lo sustituye en su sitio.
  const semilla = useCacheLectura<SemillaFicha>(claveSemilla(id));
  const fundeFicha = useLlegada(cargandoFicha);
  const fichaSemilla: Ficha | null = !lista ? fichaDesdeSemilla(semilla, id) : null;
  const cifraSemilla = cifraDesdeSemilla(semilla);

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
  const [periodoElegido, setPeriodo] = useState<Periodo>("total");
  // La curva diaria de una cartera privada no llega: se dibuja con sus resultados por jornada.
  const porJornadas = lista?.rendimiento?.estado === "privado";
  const periodo = porJornadas ? "total" : periodoElegido;
  const serie = useMemo<PuntoSerie[]>(
    () => (lista && porJornadas ? serieDeJornadas(lista) : lista?.rendimiento?.serie ?? []),
    [lista, porJornadas],
  );
  const hayHistorial = serie.length >= 2;
  const sinCurva = porJornadas && !hayHistorial;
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
    : semilla?.escudo ? (semilla.casa ? escudoCasa(semilla.casa).color1 : tinteEscudo(semilla.escudo)) : null;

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
          nombre={semilla?.nombre ?? ""}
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
        fichaSemilla ? (
          <div className="fi-llega fi-movil">
            <CabezaFicha ficha={fichaSemilla} cifra={cifraSemilla} />
            <div className="fi-graf-zona">
              <GraficaEsqueleto alto={escritorioVista ? 264 : 176}
                selector={<SelectorPeriodos valor={periodo} onElegir={setPeriodo} />} />
            </div>
            <div className="fi-tarjeta">
              <EsqueletoCartera vista={vista} alCambiarVista={setVista} />
            </div>
          </div>
        ) : (
          <EsqueletoFicha vista={vista} alCambiarVista={setVista} periodo={periodo}
            alCambiarPeriodo={setPeriodo} escritorio={escritorio} />
        )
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
                {!sinCurva && (
                  <GraficaRendimiento
                    serie={serie}
                    serieDia={periodo === "dia" ? puntosMostrados : undefined}
                    locale={locale}
                    periodo={periodo}
                    onPeriodo={setPeriodo}
                    sinSelector={porJornadas}
                    alto={264}
                    puntosFinales
                    cargando={periodo === "dia" && cargandoGrafica}
                    error={periodo === "dia" ? diaHook.error : null}
                    onReintentar={diaHook.reintentar}
                  />
                )}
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
            {!sinCurva && (
              <div className="fi-graf-zona">
                <GraficaRendimiento
                  serie={serie}
                  serieDia={periodo === "dia" ? puntosMostrados : undefined}
                  locale={locale}
                  periodo={periodo}
                  onPeriodo={setPeriodo}
                  sinSelector={porJornadas}
                  alto={escritorioVista ? 264 : 176}
                  puntosFinales={escritorioVista}
                  cargando={periodo === "dia" && cargandoGrafica}
                  error={periodo === "dia" ? diaHook.error : null}
                  onReintentar={diaHook.reintentar}
                />
              </div>
            )}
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
      <div className={`fi fi-col${fundeFicha ? ` ${fundeFicha}` : ""}`} data-casa-fi={lista?.casa ?? undefined}>
        {cuerpo}
      </div>
    );
  }
  return (
    <main className={`scroll lv-pagina fi${fundeFicha ? ` ${fundeFicha}` : ""}`} data-casa-fi={lista?.casa ?? undefined}>
      {colorHalo && !escritorioVista && (
        <div className="fi-halo" style={{ "--fi-halo": colorHalo } as React.CSSProperties} aria-hidden="true" />
      )}
      {cuerpo}
      <BarraPestanas />
    </main>
  );
}
