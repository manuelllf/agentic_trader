"use client";

import Link from "@/components/Enlace";
import { Fragment, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { finDePlazo, porcentaje, signo } from "@vennett/liga-dominio";
import { normalizeLocale } from "@/i18n/locale";
import {
  getFicha,
  previsualizarSeleccion,
  type Catalogo,
  type Ficha,
  type PreviewSeleccion,
  type Ventana,
} from "@/lib/liga/api";
import { clavePreviewHoy, promesaPreviewArranque, useCache } from "@/lib/liga/cache";
import { precargarFicha, useTrasIdle, type SemillaFicha } from "@/lib/liga/ficha";
import { guardarVolver } from "@/lib/liga/volver";
import { ErrorLiga } from "../_ui/ErrorLiga";
import { Escudo } from "../_ui/Escudo";
import { GraficaEsqueleto, HuesoLin } from "../_ui/Esqueleto";
import { GraficaRendimiento, SelectorPeriodos } from "../_ui/GraficaRendimiento";
import { useDiaFicha } from "../_ui/useDiaFicha";
import { Hoja } from "../_ui/Hoja";
import { claseRetorno } from "../_ui/claseRetorno";
import { TextoEstrategia } from "../_crear/TextoEstrategia";
import {
  cambioRevisionDe,
  cierreMercadoNY,
  extremosCartera,
  formatearDiaHora,
  formatearDiaMesNumero,
  type ElementoMias,
} from "./modelo";
import { ventana as ventanaPeriodo, type Periodo, type PuntoSerie } from "@/lib/liga/grafica";

export type AccionesElemento = {
  alEditar: () => void;
  /** Se ve la intención de editar: adelanta el editor. */
  alAcercarEdicion: () => void;
  alApuntar: () => void;
  alCadaMes: (opcion: "revisar" | "mantener") => void;
  alQuitar: () => void;
  alBorrar: () => void;
  alAbrirVentana: () => void;
  alAceptarRevision: (nombre: string) => void;
};

type RecetaConNombres = NonNullable<Ficha["receta"]> & { nombres?: Record<string, string> };

const ICONO_VENTANA = ["M7 7h11l-3-3", "M17 17H6l3 3"];
const ICONO_APUNTAR = ["M12 8v8M8 12h8", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z"];
const ICONO_QUITAR = ["M8 12h8", "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z"];
const ICONO_EDITAR = ["M4 20h4L19 9l-4-4L4 16v4Z", "m13.5 6.5 4 4"];
const ICONO_CICLO = ["M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7"];
const ICONO_BORRAR = ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"];

function Icono({ trazos }: { trazos: readonly string[] }) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {trazos.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** Hoja de acciones de una estrategia (como HojaAcciones de la app). */
export function BotonHojaAcciones({
  elemento,
  ocupada,
  tieneVentana,
  acciones,
  className = "mi-mas",
}: {
  elemento: ElementoMias;
  ocupada: boolean;
  tieneVentana: boolean;
  acciones: AccionesElemento;
  className?: string;
}) {
  const t = useTranslations();
  const [abierta, setAbierta] = useState(false);

  const elegir = (fn: () => void) => () => {
    setAbierta(false);
    fn();
  };

  const esBorrador = elemento.estado === "borr";
  const esLista = elemento.estado === "lista";
  const otroCiclo = elemento.cadaDia1 === "revisar" ? "mantener" : "revisar";

  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        aria-label={t("app_mias_menu_abrir", { nombre: elemento.nombre })}
        onPointerDown={acciones.alAcercarEdicion}
        onClick={() => { acciones.alAcercarEdicion(); setAbierta(true); }}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>

      <Hoja
        abierta={abierta}
        titulo={elemento.nombre}
        accion={t("app_mias_menu_cancelar")}
        onCerrar={() => setAbierta(false)}
      >
        <div className="mi-hoja-lista">
          {esLista && (
            <button type="button" className="mi-hoja-fila" disabled={ocupada} onClick={elegir(acciones.alApuntar)}>
              <Icono trazos={ICONO_APUNTAR} />
              <span>{t("mias_menu_apuntar")}</span>
            </button>
          )}
          {elemento.estado === "prox" && (
            <button type="button" className="mi-hoja-fila peligro" disabled={ocupada} onClick={elegir(acciones.alQuitar)}>
              <Icono trazos={ICONO_QUITAR} />
              <span>{t("mias_menu_quitar")}</span>
            </button>
          )}
          {tieneVentana && elemento.estado === "jug" && (
            <button type="button" className="mi-hoja-fila" onClick={elegir(acciones.alAbrirVentana)}>
              <Icono trazos={ICONO_VENTANA} />
              <span>{t("mias_menu_ventana")}</span>
            </button>
          )}
          <button type="button" className="mi-hoja-fila" onClick={elegir(acciones.alEditar)}>
            <Icono trazos={ICONO_EDITAR} />
            <span>{t(esBorrador ? "mias_menu_seguir" : "mias_menu_editar")}</span>
          </button>
          {!elemento.esNueva && (
            <button
              type="button"
              className="mi-hoja-fila"
              disabled={ocupada}
              onClick={elegir(() => acciones.alCadaMes(otroCiclo))}
            >
              <Icono trazos={ICONO_CICLO} />
              <span>{t(otroCiclo === "mantener" ? "mias_menu_mantener" : "mias_menu_revisar")}</span>
            </button>
          )}
          {(esLista || esBorrador) && (
            <button type="button" className="mi-hoja-fila peligro" disabled={ocupada} onClick={elegir(acciones.alBorrar)}>
              <Icono trazos={ICONO_BORRAR} />
              <span>{t("mias_menu_borrar")}</span>
            </button>
          )}
        </div>
      </Hoja>
    </>
  );
}

const RUTA_COMPARTIR = "M12 3v12M7.5 7.5 12 3l4.5 4.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5";

/** Encabezado ya conocido de una estrategia propia, para abrir su ficha al instante. */
function semillaDe(elemento: ElementoMias): SemillaFicha {
  return {
    id: elemento.id, nombre: elemento.nombre,
    escudo: elemento.estrategia?.escudo ?? elemento.escudo,
    esDueno: true,
  };
}

function Compartir({ id, className, semilla }: { id: string; className: string; semilla?: SemillaFicha }) {
  const t = useTranslations();
  const acercar = () => precargarFicha(id, semilla);
  return (
    <Link
      href={`/ficha/${id}?compartir=1`}
      prefetch={false}
      className={className}
      aria-label={t("mias_compartir")}
      onPointerEnter={acercar} onPointerDown={acercar} onFocus={acercar}
      onClick={() => guardarVolver(t("common_mias"), "/mias", id)}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={RUTA_COMPARTIR} />
      </svg>
    </Link>
  );
}

/** Hueco de la columna de la lista mientras carga (escritorio). */
export function EsqueletoLista() {
  return (
    <div aria-hidden="true" className="mi-maestro-card mi-esq-lista">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="mi-esq-fila">
          <span className="esqueleto-bloque mi-esq-circulo" />
          <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="esqueleto-bloque" style={{ width: `${62 - i * 6}%`, height: 14 }} />
            <span className="esqueleto-bloque" style={{ width: "42%", height: 11 }} />
          </span>
          <span style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
            <span className="esqueleto-bloque mi-esq-num" style={{ height: 14 }} />
            <span className="esqueleto-bloque" style={{ width: 64, height: 11 }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Escudo, nombre y situación; en escritorio las acciones caben en la misma línea. */
function CabeceraPagina({
  elemento,
  subtitulo,
  ocupada,
  tieneVentana,
  compartir = false,
  acciones,
  escritorio = false,
}: {
  elemento: ElementoMias;
  subtitulo: string;
  ocupada: boolean;
  tieneVentana: boolean;
  compartir?: boolean;
  acciones: AccionesElemento;
  escritorio?: boolean;
}) {
  const t = useTranslations();
  const destino = elemento.estado === "borr"
    ? (elemento.esNueva ? "/crear" : `/crear/${elemento.id}`)
    : `/ficha/${elemento.id}`;

  const acercar = () => { if (elemento.estado !== "borr") precargarFicha(elemento.id, semillaDe(elemento)); };
  return (
    <div className="mi-cab">
      <Link
        href={destino}
        prefetch={elemento.estado === "borr" ? undefined : false}
        className="mi-cab-izq"
        onPointerEnter={acercar} onPointerDown={acercar} onFocus={acercar}
        onClick={() => { if (elemento.estado !== "borr") guardarVolver(t("common_mias"), "/mias", elemento.id); }}
      >
        <Escudo valor={elemento.escudo} tamano={40} etiqueta={t("strategies_crest", { name: elemento.nombre })} />
        <div className="mi-cab-textos">
          <h2>{elemento.nombre}</h2>
          {subtitulo && <p>{subtitulo}</p>}
        </div>
      </Link>
      {escritorio ? (
        <div className="mi-cab-acc">
          {elemento.estado !== "borr" && (
            <button type="button" className="mi-dbtn" onPointerEnter={acciones.alAcercarEdicion} onPointerDown={acciones.alAcercarEdicion}
              onClick={acciones.alEditar}>{t("mias_menu_editar")}</button>
          )}
          {compartir && <Compartir id={elemento.id} className="mi-mas" semilla={semillaDe(elemento)} />}
          <BotonHojaAcciones elemento={elemento} ocupada={ocupada} tieneVentana={tieneVentana} acciones={acciones} />
        </div>
      ) : (
        <BotonHojaAcciones elemento={elemento} ocupada={ocupada} tieneVentana={tieneVentana} acciones={acciones} />
      )}
    </div>
  );
}

/** Cifra protagonista: entero grande, decimales pequeños y la unidad aparte. */
export function Cifra({ texto, unidad }: { texto: string; unidad?: string }) {
  const corte = Math.max(texto.lastIndexOf(","), texto.lastIndexOf("."));
  return (
    <p className="mi-cifra num">
      {corte < 0 ? texto : <>{texto.slice(0, corte)}<span className="mi-cif-dec">{texto.slice(corte)}</span></>}
      {unidad && <span className="mi-unidad">{unidad}</span>}
    </p>
  );
}

/** Sentido de la diferencia con triángulo y color; en empate solo la frase. */
export function Flecha({ valor, texto }: { valor: number; texto?: string }) {
  const t = useTranslations();
  const clase = claseRetorno(valor, 1);
  return (
    <p className={`mi-flecha${clase ? ` ${clase}` : ""}`}>
      {clase && (
        <svg width="14" height="20" viewBox="0 0 14 20" fill="currentColor" aria-hidden="true">
          <path d={clase === "bien" ? "M7 6l6 8H1z" : "M7 14 1 6h12z"} />
        </svg>
      )}
      <span>{texto ?? t(clase ? "mias_frente_sp" : "mias_empate_sp")}</span>
    </p>
  );
}

/** Página de estrategia jugando en la liga: cifra frente al S&P, curva, extremos y botón. */
export function PaginaJugando({
  elemento,
  cercana,
  activa,
  periodo,
  alCambiarPeriodo,
  ventana,
  puesto,
  totalLiga,
  vsSpJornada,
  diaFinJornada,
  ocupada,
  acciones,
  escritorio = false,
}: {
  elemento: ElementoMias;
  cercana: boolean;
  /** La página que se ve ahora: pide su ficha al momento; las vecinas esperan a estar libres. */
  activa?: boolean;
  periodo: Periodo;
  alCambiarPeriodo: (periodo: Periodo) => void;
  ventana?: Ventana;
  puesto?: number | null;
  totalLiga?: number | null;
  vsSpJornada?: number | null;
  diaFinJornada?: string | null;
  ocupada: boolean;
  acciones: AccionesElemento;
  escritorio?: boolean;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [revisionAceptada, setRevisionAceptada] = useState(false);

  const esActiva = activa ?? cercana;
  const trasIdle = useTrasIdle(cercana && !esActiva);
  const { datos: ficha, fallo: falloFicha, refrescar: refrescarFicha, cargando: cargandoFicha } =
    useCache<Ficha | string>(
      cercana && (esActiva || trasIdle) ? `ficha:${elemento.id}` : null,
      (senal) => getFicha(elemento.id, senal),
      120_000,
    );
  const fichaObj = typeof ficha === "object" && ficha ? ficha : null;
  const fichaError = typeof ficha === "string" ? ficha : falloFicha ? t("mias_error_texto") : null;
  const conVentana = ventana?.fase === "cambios";

  const serie = useMemo<PuntoSerie[]>(() => fichaObj?.rendimiento?.serie ?? [], [fichaObj]);
  const hayHistorial = serie.length >= 2;
  const diaHook = useDiaFicha(elemento.id, cercana && hayHistorial && periodo === "dia");
  const puntos = useMemo(
    () => (periodo === "dia" ? (diaHook.serie ?? []) : ventanaPeriodo(serie, periodo)),
    [periodo, diaHook.serie, serie],
  );
  const [ultimaVista, setUltimaVista] = useState<{ id: string; puntos: PuntoSerie[] } | null>(null);
  const cargandoDia = periodo === "dia" && hayHistorial && diaHook.error === null && !diaHook.serie;
  const puntosListos = puntos.length >= 2 ? puntos : null;
  if (puntosListos && (ultimaVista?.id !== elemento.id || ultimaVista.puntos !== puntosListos)) {
    setUltimaVista({ id: elemento.id, puntos: puntosListos });
  }
  const puntosMostrados = puntosListos
    ?? (cargandoDia && ultimaVista?.id === elemento.id ? ultimaVista.puntos : []);
  const ultimo = puntosMostrados.length >= 2 ? puntosMostrados[puntosMostrados.length - 1]! : null;
  const diferencia = ultimo ? ultimo.estrategia - ultimo.sp500
    : vsSpJornada != null && Number.isFinite(vsSpJornada) ? vsSpJornada : null;

  const extremos = extremosCartera(fichaObj?.posiciones, fichaObj?.mercado);
  const revision = revisionAceptada ? null : cambioRevisionDe(ventana);

  const subtitulo = puesto != null && totalLiga != null && totalLiga > 0
    ? t("mias_en_liga_puesto", { puesto, total: totalLiga })
    : "";

  let pieTexto = "";
  if (conVentana && ventana?.cierra) {
    const f = formatearDiaHora(finDePlazo(ventana.cierra), locale);
    if (f) pieTexto = t("mias_fija_cartera", { dia: f.diaSemana, hora: f.hora });
  } else if (diaFinJornada) {
    const cierre = cierreMercadoNY(diaFinJornada);
    if (cierre) {
      const f = formatearDiaHora(finDePlazo(cierre.toISOString()), locale);
      if (f) pieTexto = t("mias_cierra_jornada", { dia: f.diaSemana, hora: f.hora });
    }
  }

  const pct = locale === "en" ? "%" : "\u00A0%";
  const botonCambiar = (
    <button type="button" className={revision ? "mi-boton-neu" : "mi-boton-pri"}
      onPointerEnter={acciones.alAcercarEdicion} onPointerDown={acciones.alAcercarEdicion} onClick={acciones.alAbrirVentana}>
      {t("mias_cambiar_cartera")}
    </button>
  );
  const enlaceCartera = (
    <Link
      href={`/ficha/${elemento.id}`}
      prefetch={false}
      className="mi-boton-neu"
      onPointerEnter={() => precargarFicha(elemento.id, semillaDe(elemento))}
      onPointerDown={() => precargarFicha(elemento.id, semillaDe(elemento))}
      onFocus={() => precargarFicha(elemento.id, semillaDe(elemento))}
      onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
    >
      {t(escritorio && conVentana ? "mias_abrir_ficha" : "mias_ver_cartera")}
    </Link>
  );

  return (
    <article className="mi-pagina" aria-label={elemento.nombre}>
      <CabeceraPagina
        elemento={elemento}
        subtitulo={subtitulo}
        ocupada={ocupada}
        tieneVentana={Boolean(ventana)}
        compartir={conVentana}
        acciones={acciones}
        escritorio={escritorio}
      />

      {fichaError !== null ? (
        <ErrorLiga
          titulo={t("mias_error_t")}
          mensaje={fichaError}
          accion={{ texto: t("mias_reintentar"), onClick: () => { void refrescarFicha(); } }}
        />
      ) : (
        <>
          {diferencia != null ? (
            <>
              <Cifra texto={signo(diferencia, 1, locale)} unidad={t("mias_puntos")} />
              <Flecha valor={diferencia} />
            </>
          ) : cargandoFicha ? (
            <span className="esqueleto-bloque mi-cifra-esq" />
          ) : (
            <Cifra texto="-" />
          )}

          {ultimo ? (
            <div className="mi-leyenda num">
              <span className="mi-ley"><i /><span className="mi-ley-nom">{elemento.nombre}</span><span>{porcentaje(ultimo.estrategia, 1, locale)}</span></span>
              <span className="mi-ley sp"><i /><span>{t("mias_sp500")}</span><span>{porcentaje(ultimo.sp500, 1, locale)}</span></span>
            </div>
          ) : cargandoFicha ? (
            <div className="mi-leyenda num" aria-hidden="true">
              <span className="mi-ley"><i /><span className="mi-ley-nom">{elemento.nombre}</span><HuesoLin ancho={57} alto={12} /></span>
              <span className="mi-ley sp"><i /><span>{t("mias_sp500")}</span><HuesoLin ancho={57} alto={12} /></span>
            </div>
          ) : null}

          {cargandoFicha ? (
            <div className="mi-graf">
              <GraficaEsqueleto alto={escritorio ? 264 : 176}
                selector={<SelectorPeriodos valor={periodo} onElegir={alCambiarPeriodo} />} />
            </div>
          ) : hayHistorial ? (
            <div className="mi-graf">
              <GraficaRendimiento
                serie={serie}
                serieDia={periodo === "dia" ? puntosMostrados : undefined}
                locale={locale}
                alto={escritorio ? 264 : 176}
                puntosFinales={escritorio}
                periodo={periodo}
                onPeriodo={alCambiarPeriodo}
                cargando={periodo === "dia" && cargandoDia}
                error={periodo === "dia" ? diaHook.error : null}
                onReintentar={diaHook.reintentar}
              />
            </div>
          ) : (
            <p className="mi-curva-vacia">{t("mias_sin_datos_curva")}</p>
          )}

          {revision ? (
            <section className="mi-card">
              <p className="mi-rev">
                <b>{`${t("mias_sale_lunes")} · ${revision.sale.nombre}`}</b>
                {revision.sale.motivo && <small>{revision.sale.motivo}</small>}
              </p>
              <p className="mi-rev">
                <b>{`${t("mias_entra")} · ${revision.entra.nombre}`}</b>
                {revision.entra.motivo && <small>{revision.entra.motivo}</small>}
              </p>
              <div className="mi-dos-btn">
                <button
                  type="button"
                  className="mi-boton-pri"
                  onClick={() => {
                    setRevisionAceptada(true);
                    acciones.alAceptarRevision(revision.entra.nombre);
                  }}
                >
                  {t("mias_de_acuerdo")}
                </button>
                <button type="button" className="mi-boton-neu" onClick={acciones.alAbrirVentana}>
                  {t("mias_cambiarla")}
                </button>
              </div>
            </section>
          ) : extremos ? (
            <div className="mi-mv">
              {([[t("mias_mas_sube"), extremos.mejor], [t("mias_mas_baja"), extremos.peor]] as const).map(([rotulo, emp]) => {
                const clase = claseRetorno(emp.rentabilidad, 1);
                return (
                <Link
                  key={rotulo}
                  href={`/ficha/${elemento.id}?empresa=${encodeURIComponent(emp.ticker)}`}
                  prefetch={false}
                  className="mi-mv-col"
                  onPointerEnter={() => precargarFicha(elemento.id, semillaDe(elemento))}
                  onPointerDown={() => precargarFicha(elemento.id, semillaDe(elemento))}
                  onFocus={() => precargarFicha(elemento.id, semillaDe(elemento))}
                  onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
                >
                  <span className="mi-mv-sub">{rotulo}</span>
                  <b className="mi-mv-nom">{emp.nombre}</b>
                  <span className={`mi-mv-dato num${clase ? ` ${clase}` : ""}`}>
                    {`${signo(emp.rentabilidad, 1, locale)}${pct}`}
                  </span>
                </Link>
                );
              })}
            </div>
          ) : (
            <div className="mi-mv-vacio">
              {cargandoFicha
                ? <span className="esqueleto-bloque" style={{ display: "block", width: 120, height: 14 }} />
                : "-"}
            </div>
          )}
        </>
      )}

      {conVentana ? (
        <div className="mi-acciones fila">
          {botonCambiar}
          {escritorio ? enlaceCartera : <Compartir id={elemento.id} className="mi-compartir" semilla={semillaDe(elemento)} />}
        </div>
      ) : (
        <div className="mi-acciones">{enlaceCartera}</div>
      )}

      {pieTexto && <p className="mi-pag-pie">{pieTexto}</p>}
    </article>
  );
}

function nexo(ultima: string, idioma: "es" | "en"): string {
  if (idioma === "en") return " and ";
  return /^(i|hi(?!e))/i.test(ultima) ? " e " : " y ";
}

/** Página de estrategia lista para apuntar, apuntada (próxima) o borrador. */
export function PaginaTexto({
  elemento,
  cercana,
  activa,
  catalogo,
  proximaNumero,
  proximaDiaInicio,
  proximaCierre,
  ocupada,
  acciones,
  escritorio = false,
}: {
  elemento: ElementoMias;
  cercana: boolean;
  /** La página que se ve ahora: pide ficha y previa al momento; las vecinas, en idle. */
  activa?: boolean;
  catalogo: Catalogo | null;
  proximaNumero?: number | null;
  proximaDiaInicio?: string | null;
  proximaCierre?: string | null;
  ocupada: boolean;
  acciones: AccionesElemento;
  escritorio?: boolean;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const esBorrador = elemento.estado === "borr";
  const esProx = elemento.estado === "prox";

  const esActiva = activa ?? cercana;
  const trasIdle = useTrasIdle(cercana && !esActiva);
  const { datos: ficha, cargando: cargandoFicha } = useCache<Ficha | string>(
    cercana && (esActiva || trasIdle) && !esBorrador && !elemento.esNueva ? `ficha:${elemento.id}` : null,
    (senal) => getFicha(elemento.id, senal),
    120_000,
  );
  const fichaObj = typeof ficha === "object" && ficha ? ficha : null;
  const receta = (fichaObj?.receta ?? null) as RecetaConNombres | null;

  const { datos: preview } = useCache<PreviewSeleccion | string>(
    cercana && (esActiva || trasIdle) && !esBorrador && receta ? clavePreviewHoy(elemento.id, receta.id) : null,
    (senal) => promesaPreviewArranque<PreviewSeleccion>(elemento.id) ?? previsualizarSeleccion({
      idea: receta!.idea,
      reglas: receta!.reglas,
      excluidas: receta!.excluidas ?? [],
      pregunta: receta!.pregunta,
      pesos: receta!.pesos,
      n_empresas: receta!.n_empresas,
      reparto: receta!.reparto,
      max_por_sector: receta!.max_por_sector,
    }, senal, { soloElegidas: true }),
    300_000,
  );
  const previewObj = typeof preview === "object" && preview ? preview : null;

  const nombresEmpresas: Record<string, string> = { ...(receta?.nombres ?? {}) };
  for (const emp of previewObj?.elegidas ?? []) {
    nombresEmpresas[emp.ticker] = emp.corto?.trim() || emp.nombre?.trim() || emp.ticker;
  }

  const elegidas = (previewObj?.elegidas ?? []).map((e) => e.corto?.trim() || e.nombre?.trim() || e.ticker);

  let subtitulo = t("mias_lista_para_apuntar");
  if (esBorrador) {
    subtitulo = t("mias_borrador");
  } else if (esProx) {
    const dia = proximaDiaInicio ? formatearDiaMesNumero(proximaDiaInicio, locale) : null;
    subtitulo = dia ? t("mias_empieza_dia", { dia }) : t("mias_empieza_lunes");
  }

  let pieTexto = "";
  if (!esBorrador && !esProx && proximaCierre) {
    const f = formatearDiaHora(finDePlazo(proximaCierre), locale);
    if (f) pieTexto = t("mias_hasta_cierre", { dia: f.diaSemana, hora: f.hora });
  }

  return (
    <article className="mi-pagina" aria-label={elemento.nombre}>
      <CabeceraPagina
        elemento={elemento}
        subtitulo={subtitulo}
        ocupada={ocupada}
        tieneVentana={false}
        acciones={acciones}
        escritorio={escritorio}
      />

      {esBorrador ? (
        <section className="mi-card mi-tx">
          <p className="mi-idea">
            {elemento.idea?.trim() || t("mias_idea_vacia")}
            {" "}
            <span className="mi-cursor" aria-hidden="true" />
          </p>
        </section>
      ) : receta ? (
        <section className="mi-card mi-tx">
          <TextoEstrategia
            reglas={receta.reglas}
            catalogo={catalogo?.reglas ?? []}
            sectores={catalogo?.sectores ?? {}}
            nombres={nombresEmpresas}
            pesos={receta.pesos}
            nEmpresas={receta.n_empresas}
            reparto={receta.reparto}
            maxPorSector={receta.max_por_sector}
            cadaDia1={elemento.cadaDia1}
            tamano="grande"
          />
          {elegidas.length > 0 && (
            <p className="mi-hoy-entrarian">
              {t("mias_hoy_entrarian")}
              {elegidas.map((nom, i) => {
                const sep = i === 0 ? "" : i === elegidas.length - 1 ? nexo(nom, locale) : ", ";
                return (
                  <Fragment key={`${i}-${nom}`}>
                    {sep}
                    <b>{nom}</b>
                  </Fragment>
                );
              })}
              .
            </p>
          )}
        </section>
      ) : cargandoFicha ? (
        <section className="mi-card mi-tx" aria-hidden="true">
          {[62, 88, 88, 44].map((ancho, i) => (
            <span key={i} className="esqueleto-bloque mi-tx-esq" style={{ width: `${ancho}%` }} />
          ))}
        </section>
      ) : null}

      <div className={escritorio ? "mi-acciones fila" : "mi-acciones"}>
        {esBorrador ? (
          <button type="button" className="mi-boton-pri" onClick={acciones.alEditar}>
            {t("mias_seguir_escribiendo")}
          </button>
        ) : esProx ? (
          <Link
            href={`/ficha/${elemento.id}`}
            prefetch={false}
            className="mi-boton-neu"
            onPointerEnter={() => precargarFicha(elemento.id, semillaDe(elemento))}
            onPointerDown={() => precargarFicha(elemento.id, semillaDe(elemento))}
            onFocus={() => precargarFicha(elemento.id, semillaDe(elemento))}
            onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
          >
            {t("mias_ver_cartera")}
          </Link>
        ) : cargandoFicha ? (
          <div aria-hidden="true" style={{ display: "contents" }}>
            <span className="mi-boton-pri" style={{ justifyContent: "center", alignItems: "center", display: "flex" }}><HuesoLin ancho={150} alto={12} /></span>
            <span className="mi-boton-neu" style={{ justifyContent: "center", alignItems: "center", display: "flex" }}><HuesoLin ancho={170} alto={12} /></span>
          </div>
        ) : (
          <>
            <button type="button" className="mi-boton-pri" disabled={ocupada} onClick={acciones.alApuntar}>
              {proximaNumero != null
                ? t("mias_apuntar_jornada", { n: proximaNumero })
                : t("mias_apuntar_proxima")}
            </button>
            <button type="button" className="mi-boton-neu" onClick={acciones.alEditar}>
              {t("mias_seguir_escribiendo")}
            </button>
          </>
        )}
      </div>

      {pieTexto && <p className="mi-pag-pie">{pieTexto}</p>}
    </article>
  );
}
