"use client";

import Link from "@/components/Enlace";
import { Fragment, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { signo } from "@vennett/liga-dominio";
import { normalizeLocale } from "@/i18n/locale";
import {
  getFicha,
  previsualizarSeleccion,
  type Catalogo,
  type Ficha,
  type PreviewSeleccion,
  type Ventana,
} from "@/lib/liga/api";
import { clavePreviewHoy, useCache } from "@/lib/liga/cache";
import { precargarFicha } from "@/lib/liga/ficha";
import { guardarVolver } from "@/lib/liga/volver";
import { Escudo } from "../_ui/Escudo";
import { Hoja } from "../_ui/Hoja";
import { tinteEscudo } from "../_crear/cartera";
import { TextoEstrategia } from "../_crear/TextoEstrategia";
import { CurvaMias } from "./CurvaMias";
import {
  cambioRevisionDe,
  cierreMercadoNY,
  extremosCartera,
  formatearDiaHora,
  formatearDiaMesNumero,
  tramoSerie,
  type ElementoMias,
  type PeriodoMias,
} from "./modelo";

export type AccionesElemento = {
  alEditar: () => void;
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

/** Hoja de acciones de una estrategia en móvil y tablet (como HojaAcciones de la app). */
function BotonHojaAcciones({
  elemento,
  ocupada,
  tieneVentana,
  acciones,
}: {
  elemento: ElementoMias;
  ocupada: boolean;
  tieneVentana: boolean;
  acciones: AccionesElemento;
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
        className="mi-mas"
        aria-haspopup="dialog"
        aria-label={t("app_mias_menu_abrir", { nombre: elemento.nombre })}
        onClick={() => setAbierta(true)}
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

/** Barra de acciones directas en el panel de detalle de escritorio (sin desplegable). */
function AccionesDirectasEscritorio({
  elemento,
  ocupada,
  tieneVentana,
  acciones,
}: {
  elemento: ElementoMias;
  ocupada: boolean;
  tieneVentana: boolean;
  acciones: AccionesElemento;
}) {
  const t = useTranslations();
  const esBorrador = elemento.estado === "borr";
  const esLista = elemento.estado === "lista";

  return (
    <div className="mi-det-gestion">
      {!elemento.esNueva && (
        <div className="mi-det-ciclo">
          <span className="mi-det-etiq">{t("ficha_cada_mes")}</span>
          <div className="mi-det-pildoras" role="group" aria-label={t("ficha_cada_mes")}>
            {(["revisar", "mantener"] as const).map((opcion) => (
              <button
                key={opcion}
                type="button"
                className="mi-det-chip"
                aria-pressed={elemento.cadaDia1 === opcion}
                disabled={ocupada}
                onClick={() => acciones.alCadaMes(opcion)}
              >
                {t(opcion === "revisar" ? "ficha_se_revisa" : "ficha_se_mantiene")}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mi-det-enlaces">
        <button type="button" className="mi-det-acc" onClick={acciones.alEditar}>
          <Icono trazos={ICONO_EDITAR} />
          <span>{t(esBorrador ? "mias_menu_seguir" : "mias_menu_editar")}</span>
        </button>
        {tieneVentana && elemento.estado === "jug" && (
          <button type="button" className="mi-det-acc" onClick={acciones.alAbrirVentana}>
            <Icono trazos={ICONO_VENTANA} />
            <span>{t("mias_menu_ventana")}</span>
          </button>
        )}
        {elemento.estado === "prox" && (
          <button type="button" className="mi-det-acc peligro" disabled={ocupada} onClick={acciones.alQuitar}>
            <Icono trazos={ICONO_QUITAR} />
            <span>{t("mias_menu_quitar")}</span>
          </button>
        )}
        {(esLista || esBorrador) && (
          <button type="button" className="mi-det-acc peligro" disabled={ocupada} onClick={acciones.alBorrar}>
            <Icono trazos={ICONO_BORRAR} />
            <span>{t("mias_menu_borrar")}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function CabeceraPagina({
  elemento,
  subtitulo,
  ocupada,
  tieneVentana,
  acciones,
  escritorio = false,
}: {
  elemento: ElementoMias;
  subtitulo: string;
  ocupada: boolean;
  tieneVentana: boolean;
  acciones: AccionesElemento;
  escritorio?: boolean;
}) {
  const t = useTranslations();
  const destino = elemento.estado === "borr"
    ? (elemento.esNueva ? "/crear" : `/crear/${elemento.id}`)
    : `/ficha/${elemento.id}`;

  return (
    <div className="mi-pag-top">
      <Link
        href={destino}
        className="mi-pag-izq"
        onPointerEnter={() => { if (elemento.estado !== "borr") precargarFicha(elemento.id); }}
        onClick={() => { if (elemento.estado !== "borr") guardarVolver(t("common_mias"), "/mias", elemento.id); }}
      >
        <Escudo valor={elemento.escudo} baldosa tamano={54} etiqueta={t("strategies_crest", { name: elemento.nombre })} />
        <span className="mi-pag-textos">
          <b>{elemento.nombre}</b>
          <small>{subtitulo}</small>
        </span>
      </Link>
      {escritorio ? (
        elemento.estado !== "borr" ? (
          <Link
            href={destino}
            className="mi-det-abrir"
            onPointerEnter={() => precargarFicha(elemento.id)}
            onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
          >
            {t("mias_abrir_ficha")}
          </Link>
        ) : null
      ) : (
        <BotonHojaAcciones elemento={elemento} ocupada={ocupada} tieneVentana={tieneVentana} acciones={acciones} />
      )}
    </div>
  );
}

/** Página de estrategia jugando en la liga: cifra frente al S&P, curva, extremos y botón. */
export function PaginaJugando({
  elemento,
  cercana,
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
  periodo: PeriodoMias;
  alCambiarPeriodo: () => void;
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

  const { datos: ficha, fallo: falloFicha, refrescar: refrescarFicha, cargando: cargandoFicha } =
    useCache<Ficha | string>(
      cercana ? `ficha:${elemento.id}` : null,
      (senal) => getFicha(elemento.id, senal),
      120_000,
    );
  const fichaObj = typeof ficha === "object" && ficha ? ficha : null;
  const fichaError = typeof ficha === "string" ? ficha : falloFicha ? t("mias_error_texto") : null;
  const conVentana = ventana?.fase === "cambios";

  const puntos = tramoSerie(fichaObj?.rendimiento?.serie, periodo);
  const ultimo = puntos.length >= 2 ? puntos[puntos.length - 1]! : null;
  const difMercado = fichaObj?.mercado?.diferencia;
  const diferencia = ultimo ? ultimo.e - ultimo.s
    : periodo === "J" && difMercado != null ? Number(difMercado)
      : vsSpJornada != null && Number.isFinite(vsSpJornada) ? vsSpJornada : null;

  const extremos = extremosCartera(fichaObj?.posiciones, fichaObj?.mercado);
  const revision = revisionAceptada ? null : cambioRevisionDe(ventana);

  const subtitulo = puesto != null && totalLiga != null && totalLiga > 0
    ? t("mias_puesto_liga", { puesto, total: totalLiga })
    : t("mias_en_la_liga");

  let pieTexto = "";
  if (conVentana && ventana?.cierra) {
    const f = formatearDiaHora(ventana.cierra, locale);
    if (f) pieTexto = t("mias_fija_cartera", { dia: f.diaSemana, hora: f.hora });
  } else if (diaFinJornada) {
    const cierre = cierreMercadoNY(diaFinJornada);
    if (cierre) {
      const f = formatearDiaHora(cierre, locale);
      if (f) pieTexto = t("mias_cierra_jornada", { dia: f.diaSemana, hora: f.hora });
    }
  }

  const pct = locale === "en" ? "%" : "\u00A0%";

  return (
    <article className="mi-pagina" aria-label={elemento.nombre}>
      <CabeceraPagina
        elemento={elemento}
        subtitulo={subtitulo}
        ocupada={ocupada}
        tieneVentana={Boolean(ventana)}
        acciones={acciones}
        escritorio={escritorio}
      />

      {fichaError !== null ? (
        <div className="mi-vacio-app" role="alert">
          <h2>{t("mias_error_t")}</h2>
          <p>{fichaError}</p>
          <button type="button" className="mi-boton-pri" onClick={refrescarFicha}>
            {t("mias_reintentar")}
          </button>
        </div>
      ) : (
        <>
      <div className="mi-cf">
        {diferencia != null ? (
          <>
            <span className="mi-cifra num">{signo(diferencia, 1, locale)}</span>
            <span className="mi-cf-texto">{t(diferencia < 0 ? "mias_puntos_bajo" : diferencia > 0 ? "mias_puntos_sobre" : "mias_puntos_igual")}</span>
          </>
        ) : cargandoFicha ? (
          <span className="esqueleto-bloque" style={{ width: 70, height: 34 }} />
        ) : (
          <span className="mi-cifra num">-</span>
        )}
        <button
          type="button"
          className="mi-periodo"
          onClick={alCambiarPeriodo}
          aria-label={t("mias_cambiar_periodo_aria")}
        >
          {t(periodo === "T" ? "mias_periodo_total" : "mias_periodo_semana")}
        </button>
      </div>

      {cargandoFicha ? (
        <div className="mi-curva vacia" aria-hidden="true">
          <span className="esqueleto-bloque" style={{ display: "block", width: "100%", height: 160 }} />
        </div>
      ) : (
        <CurvaMias puntos={puntos} colorEscudo={tinteEscudo(elemento.escudo)} className={escritorio ? "desk" : undefined} />
      )}

      {revision ? (
        <div className="mi-mv">
          <div className="mi-mv-col">
            <span className="mi-mv-sub">{t("mias_sale_lunes")}</span>
            <b className="mi-mv-nom">{revision.sale.nombre}</b>
            {revision.sale.motivo && <span className="mi-mv-sub">{revision.sale.motivo}</span>}
          </div>
          <div className="mi-mv-col">
            <span className="mi-mv-sub">{t("mias_entra")}</span>
            <b className="mi-mv-nom">{revision.entra.nombre}</b>
            {revision.entra.motivo && <span className="mi-mv-sub">{revision.entra.motivo}</span>}
          </div>
        </div>
      ) : extremos ? (
        <div className="mi-mv">
          <Link
            href={`/ficha/${elemento.id}?empresa=${encodeURIComponent(extremos.mejor.ticker)}`}
            className="mi-mv-col"
            onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
          >
            <span className="mi-mv-sub">{t("mias_mas_sube")}</span>
            <b className="mi-mv-nom">{extremos.mejor.nombre}</b>
            <span className={`mi-mv-dato num ${extremos.mejor.rentabilidad >= 0 ? "bien" : "mal"}`}>
              {`${signo(extremos.mejor.rentabilidad, 1, locale)}${pct}`}
            </span>
          </Link>
          <Link
            href={`/ficha/${elemento.id}?empresa=${encodeURIComponent(extremos.peor.ticker)}`}
            className="mi-mv-col"
            onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
          >
            <span className="mi-mv-sub">{t("mias_mas_baja")}</span>
            <b className="mi-mv-nom">{extremos.peor.nombre}</b>
            <span className={`mi-mv-dato num ${extremos.peor.rentabilidad >= 0 ? "bien" : "mal"}`}>
              {`${signo(extremos.peor.rentabilidad, 1, locale)}${pct}`}
            </span>
          </Link>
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

      {revision ? (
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
      ) : conVentana ? (
        <div className="mi-dos-btn">
          <button type="button" className="mi-boton-pri" onClick={acciones.alAbrirVentana}>
            {t("mias_cambiar_cartera")}
          </button>
          <Link
            href={`/ficha/${elemento.id}?compartir=1`}
            className="mi-compartir"
            aria-label={t("mias_compartir")}
            onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
            </svg>
          </Link>
        </div>
      ) : (
        <Link
          href={`/ficha/${elemento.id}`}
          className="mi-boton-neu"
          onPointerEnter={() => precargarFicha(elemento.id)}
          onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
        >
          {t("mias_ver_cartera")}
        </Link>
      )}

      <p className="mi-pag-pie">{pieTexto || "\u00A0"}</p>

      {escritorio && (
        <AccionesDirectasEscritorio elemento={elemento} ocupada={ocupada} tieneVentana={Boolean(ventana)} acciones={acciones} />
      )}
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

  const { datos: ficha } = useCache<Ficha | string>(
    cercana && !esBorrador && !elemento.esNueva ? `ficha:${elemento.id}` : null,
    (senal) => getFicha(elemento.id, senal),
    120_000,
  );
  const fichaObj = typeof ficha === "object" && ficha ? ficha : null;
  const receta = (fichaObj?.receta ?? null) as RecetaConNombres | null;

  const { datos: preview } = useCache<PreviewSeleccion | string>(
    cercana && !esBorrador && receta ? clavePreviewHoy(elemento.id, receta.id) : null,
    (senal) => previsualizarSeleccion({
      idea: receta!.idea,
      reglas: receta!.reglas,
      excluidas: receta!.excluidas ?? [],
      pregunta: receta!.pregunta,
      pesos: receta!.pesos,
      n_empresas: receta!.n_empresas,
      reparto: receta!.reparto,
      max_por_sector: receta!.max_por_sector,
    }, senal),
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
    const f = formatearDiaHora(proximaCierre, locale);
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

      <div className="mi-tx">
        {esBorrador ? (
          <p className="mi-idea">
            {elemento.idea?.trim() || t("mias_idea_vacia")}
            {" "}
            <span className="mi-cursor" aria-hidden="true" />
          </p>
        ) : (
          <>
            {receta && (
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
            )}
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
          </>
        )}
      </div>

      {esBorrador ? (
        <button type="button" className="mi-boton-pri" onClick={acciones.alEditar}>
          {t("mias_seguir_escribiendo")}
        </button>
      ) : esProx ? (
        <Link
          href={`/ficha/${elemento.id}`}
          className="mi-boton-neu"
          onPointerEnter={() => precargarFicha(elemento.id)}
          onClick={() => guardarVolver(t("common_mias"), "/mias", elemento.id)}
        >
          {t("mias_ver_cartera")}
        </Link>
      ) : (
        <button type="button" className="mi-boton-pri" disabled={ocupada} onClick={acciones.alApuntar}>
          {proximaNumero != null
            ? t("mias_apuntar_jornada", { n: proximaNumero })
            : t("mias_apuntar_proxima")}
        </button>
      )}

      <p className="mi-pag-pie">{pieTexto || "\u00A0"}</p>

      {escritorio && (
        <AccionesDirectasEscritorio elemento={elemento} ocupada={ocupada} tieneVentana={false} acciones={acciones} />
      )}
    </article>
  );
}
