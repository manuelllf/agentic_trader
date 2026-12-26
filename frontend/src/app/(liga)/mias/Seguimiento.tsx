"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { useConfirmar } from "@/components/Confirmar";
import { normalizeLocale } from "@/i18n/locale";
import { signo } from "@vennett/liga-dominio";
import type { Estrategia } from "@/lib/liga/api";
import { invalidar, useCache } from "@/lib/liga/cache";
import { CurvaSeguimiento } from "./CurvaMias";
import {
  HojaAddPosicion,
  HojaAnadirEmpresa,
  HojaCartera,
  HojaComparar,
  HojaCrear,
  HojaEditarCompra,
  HojaImportar,
  HojaLista,
  HojaMovimiento,
  HojaPeriodo,
} from "./HojasSeguimiento";
import { IconoMas, IconoSeguimiento, TileSeguimiento } from "./IconosSeguimiento";
import { useNombresEmpresas } from "./nombres";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { tokenSesion } from "@/lib/liga/supabase";
import {
  borrarCartera,
  borrarLista,
  borrarMovimiento,
  borrarMovimientoKeepalive,
  getCoincidencias,
  getDetalleCartera,
  getResumenSeguimiento,
  getSerieCartera,
  quitarItem,
  quitarItemKeepalive,
  type CarteraDetalle,
  type CarteraResumen,
  type Coincidencias,
  type Compra,
  type ListaResumen,
  type PeriodoSerie,
  type Posicion,
  type SeguimientoResumen,
  type SerieCartera,
} from "./seguimientoApi";
import {
  accionesTexto,
  costePosicion,
  diferenciaSerie,
  dolares,
  dolaresConSigno,
  fechaCorta,
  fechaLarga,
  parsearPct,
  porcentajeSeguimiento as porcentaje,
  pesoTexto,
  posicionSinMovimientos,
  puntoFinalSerie,
  precioActual,
  resultadoPosicion,
} from "./seguimientoModelo";
import "../ficha/[id]/ficha.css";

type Seleccion = { tipo: "cartera" | "lista"; id: string };
type PrecioLista = { precio: number | null; hoy: number | null };

/** Borrado aplazado: la fila ya colapsó en pantalla pero el DELETE aún no ha salido. */
type BorradoPendiente =
  | { vez: number; tipo: "empresa"; listaId: string; ticker: string; nombre: string; fase: "colapsando" | "oculto" | "enviando" }
  | { vez: number; tipo: "compra"; carteraId: string; compraId: string; tipoMov?: string; fase: "colapsando" | "oculto" | "enviando" };

const DURACION_COLAPSO = 280;
const PLAZO_DESHACER = 5000;

function movimientoReducido(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Fila que se colapsa midiendo su altura: sin ese número inicial no hay transición que ver. */
function FilaColapsable({ colapsa, className, children }: {
  colapsa: boolean; className?: string; children: ReactNode;
}) {
  const ref = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !colapsa || movimientoReducido()) return;
    const alto = el.offsetHeight;
    if (!alto) return;
    el.style.height = `${alto}px`;
    const raf = requestAnimationFrame(() => {
      el.style.transition = "height .28s cubic-bezier(.32,.72,0,1), opacity .28s ease, padding .28s ease, margin .28s ease";
      el.style.height = "0px";
      el.style.opacity = "0";
      el.style.paddingTop = "0px";
      el.style.paddingBottom = "0px";
      el.style.marginTop = "0px";
      el.style.marginBottom = "0px";
    });
    return () => cancelAnimationFrame(raf);
  }, [colapsa]);
  return (
    <li ref={ref} className={`${className ?? ""}${colapsa ? " sg-fila-colapsando" : ""}`}>
      {children}
    </li>
  );
}

/** Aviso del borrado pendiente: se anuncia solo, el botón recibe el foco y dura el plazo. */
function AvisoDeshacer({ texto, alDeshacer }: { texto: string; alDeshacer: () => void }) {
  const t = useTranslations();
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="sg-deshacer" role="status" aria-live="polite">
      <span>{texto}</span>
      <button type="button" ref={ref} onClick={alDeshacer}>{t("seguimiento_deshacer")}</button>
      <span className="sg-deshacer-bar" aria-hidden="true" />
    </div>
  );
}

function esResumen(valor: unknown): valor is SeguimientoResumen {
  return typeof valor === "object" && valor !== null && "carteras" in valor && "listas" in valor;
}

function esDetalle(valor: unknown): valor is CarteraDetalle {
  return typeof valor === "object" && valor !== null && "posiciones" in valor && "nombre" in valor;
}

function esSerie(valor: unknown): valor is SerieCartera {
  return typeof valor === "object" && valor !== null && "c" in valor && "s" in valor;
}

function ListaSeguimiento({
  carteras, listas, horaConsulta, onAbrir, onCrear,
}: {
  carteras: readonly CarteraResumen[];
  listas: readonly ListaResumen[];
  horaConsulta: string;
  onAbrir: (tipo: "cartera" | "lista", id: string) => void;
  onCrear?: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  if (carteras.length === 0 && listas.length === 0) {
    return (
      <div className="sg-hueco">
        <h2>{t("seguimiento_vacia_t")}</h2>
        <p>{t("seguimiento_vacia_d")}</p>
        {onCrear && (
          <button type="button" className="mi-boton-pri" onClick={onCrear}>
            {t("seguimiento_vacia_boton")}
          </button>
        )}
      </div>
    );
  }
  return (
    <>
      <ul className="lv-lista sg-lista">
        {carteras.map((c) => {
          const dif = parsearPct(c.dif);
          const clase = dif === null ? "" : dif >= 0 ? "bien" : "mal";
          return (
            <li key={`cartera-${c.id}`} className="lv-fila">
              <button type="button" className="lv-fila-abre" onClick={() => onAbrir("cartera", c.id)}>
                <TileSeguimiento tipo="wallet" tamano={34} />
                <span className="lv-nombre">
                  <b>{c.nombre}</b>
                  <small>{t("seguimiento_empresas_valor", {
                    count: c.empresas, valor: dolares(Number(c.valor), locale),
                  })}</small>
                </span>
              </button>
              {dif !== null ? (
                <span className={`lv-pildora num ${clase}`}>
                  {t("seguimiento_pp", { valor: signo(dif, 1, locale) })}
                </span>
              ) : <span />}
            </li>
          );
        })}
        {listas.map((l) => (
          <li key={`lista-${l.id}`} className="lv-fila">
            <button type="button" className="lv-fila-abre" onClick={() => onAbrir("lista", l.id)}>
              <TileSeguimiento tipo="lista" tamano={34} />
              <span className="lv-nombre">
                <b>{l.nombre}</b>
                <small>{t("seguimiento_empresas", { count: l.empresas })}</small>
              </span>
            </button>
            <span />
          </li>
        ))}
      </ul>
      {horaConsulta && (
        <p className="sg-pie">{t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}</p>
      )}
    </>
  );
}

function MaestroSeguimiento({
  carteras, listas, activa, horaConsulta, onSeleccionar,
}: {
  carteras: readonly CarteraResumen[];
  listas: readonly ListaResumen[];
  activa: Seleccion | null;
  horaConsulta: string;
  onSeleccionar: (tipo: "cartera" | "lista", id: string) => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  return (
    <section className="mi-maestro sg-maestro" aria-label={t("seguimiento_lista_aria")}>
      <div className="mi-maestro-cab sg-maestro-cab" aria-hidden="true">
        <span>{t("seguimiento_col_cartera")}</span>
        <span className="num der">{t("seguimiento_col_dif")}</span>
      </div>
      <ul className="mi-maestro-lista">
        {carteras.map((c) => {
          const activaEsta = activa?.tipo === "cartera" && activa.id === c.id;
          const dif = parsearPct(c.dif);
          const clase = dif === null ? "" : dif >= 0 ? "bien" : "mal";
          return (
            <li key={`cartera-${c.id}`} className={`mi-maestro-item${activaEsta ? " activa" : ""}`}>
              <button
                type="button"
                className="mi-maestro-btn"
                aria-current={activaEsta ? "true" : undefined}
                onClick={() => onSeleccionar("cartera", c.id)}
              >
                <span className="mi-maestro-izq">
                  <TileSeguimiento tipo="wallet" tamano={38} />
                  <span className="mi-maestro-txt">
                    <b>{c.nombre}</b>
                    <small>{t("seguimiento_empresas_valor", {
                      count: c.empresas, valor: dolares(Number(c.valor), locale),
                    })}</small>
                  </span>
                </span>
                <span className={`mi-maestro-num num der${clase ? ` ${clase}` : ""}`}>
                  {dif !== null ? t("seguimiento_pp", { valor: signo(dif, 1, locale) }) : "-"}
                </span>
              </button>
            </li>
          );
        })}
        {listas.map((l) => {
          const activaEsta = activa?.tipo === "lista" && activa.id === l.id;
          return (
            <li key={`lista-${l.id}`} className={`mi-maestro-item${activaEsta ? " activa" : ""}`}>
              <button
                type="button"
                className="mi-maestro-btn"
                aria-current={activaEsta ? "true" : undefined}
                onClick={() => onSeleccionar("lista", l.id)}
              >
                <span className="mi-maestro-izq">
                  <TileSeguimiento tipo="lista" tamano={38} />
                  <span className="mi-maestro-txt">
                    <b>{l.nombre}</b>
                    <small>{t("seguimiento_empresas", { count: l.empresas })}</small>
                  </span>
                </span>
                <span className="mi-maestro-num num der">-</span>
              </button>
            </li>
          );
        })}
      </ul>
      {horaConsulta && (
        <p className="mi-maestro-pie">{t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}</p>
      )}
    </section>
  );
}

export type CoinResumen = {
  compartidas: number;
  soloTuya: number;
  soloEstrategia: number;
  totalEstrategia: number;
};

function DetalleCartera({
  cartera, detalle, serie, periodo, modoPos, nombres, estrategiaEnlazada, movil, horaConsulta,
  detalleError = false, onReintentar, coinResumen = null,
  onVolver, onAbrirPeriodo, onModo, onComparar, onAbrirPosicion, onAddPosicion, onOpciones,
  onImportar, onVerCoincidencias,
}: {
  cartera: CarteraResumen;
  detalle: CarteraDetalle | null;
  serie: SerieCartera | null;
  periodo: PeriodoSerie;
  modoPos: "diario" | "total";
  nombres: Record<string, string>;
  estrategiaEnlazada: Estrategia | null;
  movil: boolean;
  horaConsulta: string;
  detalleError?: boolean;
  onReintentar?: () => void;
  coinResumen?: CoinResumen | null;
  onVolver: () => void;
  onAbrirPeriodo: () => void;
  onModo: (modo: "diario" | "total") => void;
  onComparar: () => void;
  onAbrirPosicion: (ticker: string) => void;
  onAddPosicion: () => void;
  onOpciones: () => void;
  onImportar: () => void;
  onVerCoincidencias: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const posiciones = detalle?.posiciones ?? [];
  const vacia = detalle ? posiciones.length === 0 : cartera.empresas === 0;
  const valor = detalle ? Number(detalle.valor) : Number(cartera.valor);
  const sub = vacia
    ? t("seguimiento_cartera_sub_nueva")
    : t("seguimiento_cartera_sub", { valor: dolares(valor, locale) });
  const fin = puntoFinalSerie(serie);
  const sinSerieEstrategia = Boolean(cartera.estrategia_id) && serie !== null
    && serie.c.length > 0 && fin.e === null;
  const nombreRef = !sinSerieEstrategia && estrategiaEnlazada?.nombre
    ? estrategiaEnlazada.nombre
    : t("seguimiento_sp500");
  const dif = serie
    ? diferenciaSerie(serie, Boolean(cartera.estrategia_id))
    : (periodo === "total" ? parsearPct(cartera.dif) : null);
  const etiquetaEstrategia = estrategiaEnlazada?.nombre ?? (cartera.estrategia_id ? t("seguimiento_estrategia") : null);
  const abiertas = posiciones
    .filter((p) => !p.cerrada)
    .slice()
    .sort((a, b) => Number(b.valor ?? 0) - Number(a.valor ?? 0));
  const cerradas = posiciones.filter((p) => p.cerrada);
  const realizadoTotal = posiciones.reduce((acc, p) => acc + (Number(p.realizado) || 0), 0);
  const dividendosTotal = posiciones.reduce((acc, p) => acc + (Number(p.dividendos) || 0), 0);
  const primerIndiceE = serie?.e
    ? serie.e.findIndex((v) => parsearPct(v) !== null)
    : -1;
  const pieCurva = serie && serie.d?.length
    ? (primerIndiceE > 0 && serie.d[primerIndiceE]
      ? t("seguimiento_curva_bloque_pie_tarde", {
        fecha: fechaCorta(serie.d[0]!, locale),
        estrategia: estrategiaEnlazada?.nombre ?? t("seguimiento_estrategia"),
        fechaEstrategia: fechaCorta(serie.d[primerIndiceE]!, locale),
      })
      : t("seguimiento_curva_bloque_pie", { fecha: fechaCorta(serie.d[0]!, locale) }))
    : null;
  const textoPeriodoBtn = periodo === "semana"
    ? t("seguimiento_semana")
    : periodo === "mes"
      ? t("seguimiento_periodo_btn_mes")
      : t("seguimiento_periodo_btn_inicio");

  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: cartera.nombre })}>
      {movil && (
        <button type="button" className="sg-volver" onClick={onVolver}>
          <IconoSeguimiento glifo="atras" tamano={16} grosor={2.2} />
          <span>{t("seguimiento_volver")}</span>
        </button>
      )}
      <div className="mi-pag-top">
        <div className="mi-pag-izq">
          <TileSeguimiento tipo="wallet" tamano={54} />
          <span className="mi-pag-textos">
            <b>{cartera.nombre}</b>
            <small>{sub}</small>
          </span>
        </div>
        <button type="button" className="sg-more" aria-label={t("seguimiento_opciones")} onClick={onOpciones}>
          <IconoMas />
        </button>
      </div>

      {detalleError && !detalle ? (
        <div className="sg-hueco sg-hueco-cartera" role="alert">
          <h2>{t("seguimiento_error_cargar")}</h2>
          <button type="button" className="mi-boton-pri" onClick={onReintentar}>
            {t("seguimiento_reintentar")}
          </button>
        </div>
      ) : vacia ? (
        <>
          <div className="sg-hueco sg-hueco-cartera">
            <h2>{t("seguimiento_primera_operacion_t")}</h2>
            <p>{t("seguimiento_primera_operacion_d")}</p>
            <div className="sg-vacio-acciones">
              <button type="button" className="mi-boton-pri" onClick={onAddPosicion}>
                {t("seguimiento_registrar_operacion")}
              </button>
              <button type="button" className="mi-boton-neu" onClick={onImportar}>
                {t("seguimiento_importar_fichero")}
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="mi-cf">
            {dif !== null ? (
              <>
                <span className="mi-cifra num">{signo(dif, 1, locale)}</span>
                <span className="mi-cf-texto">
                  {t(dif < 0 ? "seguimiento_puntos_bajo" : dif > 0 ? "seguimiento_puntos_sobre" : "seguimiento_puntos_igual", { ref: nombreRef })}
                </span>
              </>
            ) : <span className="mi-cifra num">-</span>}
            <button
              type="button"
              className="mi-periodo sg-periodo-btn"
              aria-label={t("seguimiento_cambiar_periodo_aria")}
              onClick={onAbrirPeriodo}
            >
              <span>{textoPeriodoBtn}</span>
              <IconoSeguimiento glifo="selector" tamano={14} grosor={2} />
            </button>
          </div>
          {sinSerieEstrategia && (
            <p className="sg-pie">{t("seguimiento_estrategia_sin_sesiones")}</p>
          )}
          {(serie?.excluidas?.length ?? 0) > 0 && (
            <p className="sg-pie">
              {t("seguimiento_sin_cotizaciones_curva", { tickers: serie!.excluidas!.join(", ") })}
            </p>
          )}

          {serie ? (
            <CurvaSeguimiento
              key={`${cartera.id}-${periodo}`}
              serie={serie}
              etiquetaEstrategia={etiquetaEstrategia}
              className={movil ? undefined : "desk"}
            />
          ) : (
            <div className="mi-curva vacia" role="status" aria-live="polite">
              <span className="sr-only">{t("seguimiento_cargando")}</span>
              <span aria-hidden="true" className="esqueleto-bloque sg-esq-curva" />
            </div>
          )}

          <ul className="cu-grupo sg-comparar">
            <li>
              <div className="cu-celda con-ico">
                <span className="sw" />
                <span>{t("seguimiento_tu_cartera")}</span>
                <span className="valor fuerte num">{fin.c !== null ? porcentaje(fin.c, 1, locale) : "-"}</span>
                <span />
              </div>
            </li>
            <li>
              <button type="button" className="cu-celda con-ico" onClick={onComparar}>
                <span className="sw est" />
                <span className="sg-comp-nombre">
                  {estrategiaEnlazada?.nombre ?? t("seguimiento_elegir_estrategia")}
                </span>
                <span className="valor fuerte num">
                  {cartera.estrategia_id && fin.e !== null ? porcentaje(fin.e, 1, locale) : ""}
                </span>
                <span className="sg-chev"><IconoSeguimiento glifo="chev" tamano={16} grosor={2} /></span>
              </button>
            </li>
            <li>
              <div className="cu-celda con-ico">
                <span className="sw sp" />
                <span>{t("seguimiento_sp500")}</span>
                <span className="valor fuerte num">{fin.s !== null ? porcentaje(fin.s, 1, locale) : "-"}</span>
                <span />
              </div>
            </li>
          </ul>
          {pieCurva && <p className="cu-pie sg-bloque-pie">{pieCurva}</p>}

          {cartera.estrategia_id ? (
            <ul className="cu-grupo sg-coinc-caja">
              <li>
                <button
                  type="button"
                  className="cu-celda alta"
                  onClick={onVerCoincidencias}
                  style={{ gridTemplateColumns: "minmax(0,1fr) auto auto" }}
                >
                  <span className="t">
                    <b style={{ fontWeight: 600 }}>{t("seguimiento_coincidencias")}</b>
                    <small>
                      {coinResumen
                        ? `${t("seguimiento_coin_compartidas", { count: coinResumen.compartidas })} · ${t("seguimiento_coin_solo_tuyas", { count: coinResumen.soloTuya })} · ${t("seguimiento_coin_solo_estrategia_corto", { count: coinResumen.soloEstrategia })}`
                        : t("seguimiento_coin_sin_estrategia_sub")}
                    </small>
                  </span>
                  <span className="valor fuerte num">
                    {coinResumen ? `${coinResumen.compartidas}/${coinResumen.totalEstrategia}` : ""}
                  </span>
                  <span className="sg-chev"><IconoSeguimiento glifo="chev" tamano={16} grosor={2} /></span>
                </button>
              </li>
            </ul>
          ) : (
            <ul className="cu-grupo sg-coinc-caja">
              <li>
                <button
                  type="button"
                  className="cu-celda alta"
                  onClick={onComparar}
                  style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}
                >
                  <span className="t">
                    <b style={{ fontWeight: 600 }}>{t("seguimiento_coincidencias")}</b>
                    <small>{t("seguimiento_coin_sin_estrategia_sub")}</small>
                  </span>
                  <span className="sg-chev"><IconoSeguimiento glifo="chev" tamano={16} grosor={2} /></span>
                </button>
              </li>
            </ul>
          )}

          <SegmentoLiga
            className="sg-modpos"
            etiquetaGrupo={t("seguimiento_modo_posiciones_aria")}
            valor={modoPos}
            opciones={[
              { valor: "diario", etiqueta: t("seguimiento_diario") },
              { valor: "total", etiqueta: t("seguimiento_acumulado") },
            ]}
            onChange={onModo}
          />
          <div className="sg-emp-cab">
            <span>{t("seguimiento_posiciones")}</span>
            <span>{t(modoPos === "diario" ? "seguimiento_hoy" : "seguimiento_resultado")}</span>
          </div>
          <ul className="fi-lista-plana">
            {abiertas.map((p, i) => {
              const nombre = nombres[p.ticker] ?? p.ticker;
              const valorPct = parsearPct(modoPos === "diario" ? p.hoy_pct : p.total_pct);
              const clase = valorPct === null ? "" : valorPct >= 0 ? "bien" : "mal";
              const pesoPct = parsearPct(p.peso);
              const subFila = `${t("seguimiento_acciones_valor", {
                acciones: Number(p.acciones), texto: accionesTexto(p.acciones, locale),
                valor: p.valor != null ? dolares(Number(p.valor), locale) : "-",
              })}${pesoPct !== null ? ` · ${t("seguimiento_peso", { peso: pesoTexto(pesoPct, locale) })}` : ""}`;
              return (
                <li key={p.ticker}>
                  <button
                    type="button"
                    className={`fi-emp-fila${i > 0 ? " sep" : ""}`}
                    onClick={() => onAbrirPosicion(p.ticker)}
                  >
                    <span className="fi-emp-izq">
                      <b>{nombre}</b>
                      <small>{subFila}</small>
                    </span>
                    <span className={`lv-pildora num${clase ? ` ${clase}` : " neutro"}`}>
                      {valorPct === null ? "-" : porcentaje(valorPct, 1, locale)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {(realizadoTotal !== 0 || dividendosTotal > 0) && (
            <>
              <p className="cu-cab">{t("seguimiento_ventas_dividendos_cab")}</p>
              <ul className="cu-grupo">
                {realizadoTotal !== 0 && (
                  <li>
                    <div className="cu-celda dato">
                      <span>{t("seguimiento_resultado_realizado")}</span>
                      <span className="valor fuerte num">{dolaresConSigno(realizadoTotal, locale)}</span>
                    </div>
                  </li>
                )}
                {dividendosTotal > 0 && (
                  <li>
                    <div className="cu-celda dato">
                      <span>{t("seguimiento_dividendos_cobrados")}</span>
                      <span className="valor fuerte num">{dolaresConSigno(dividendosTotal, locale)}</span>
                    </div>
                  </li>
                )}
              </ul>
            </>
          )}

          {cerradas.length > 0 && (
            <>
              <div className="sg-emp-cab sg-cerradas-cab">
                <span>{t("seguimiento_posiciones_cerradas")}</span>
                <span>{t("seguimiento_realizado_cab")}</span>
              </div>
              <ul className="fi-lista-plana">
                {cerradas.map((p, i) => {
                  const nombre = nombres[p.ticker] ?? p.ticker;
                  const movs = p.movimientos && p.movimientos.length > 0 ? p.movimientos : p.compras;
                  const ultVenta = [...movs].reverse()
                    .find((m) => (m.tipo ?? "compra") === "venta");
                  const cerradoPct = parsearPct(p.total_pct);
                  const subFila = `${ultVenta
                    ? t("seguimiento_cerrada_el", { fecha: fechaCorta(ultVenta.fecha, locale) })
                    : t("seguimiento_posicion_estado_cerrada")} · ${dolaresConSigno(Number(p.realizado) || 0, locale)}`;
                  return (
                    <li key={p.ticker}>
                      <button
                        type="button"
                        className={`fi-emp-fila${i > 0 ? " sep" : ""}`}
                        onClick={() => onAbrirPosicion(p.ticker)}
                      >
                        <span className="fi-emp-izq">
                          <b>{nombre}</b>
                          <small>{subFila}</small>
                        </span>
                        <span className="lv-pildora neutro num">
                          {cerradoPct !== null
                            ? porcentaje(cerradoPct, 1, locale)
                            : t("seguimiento_acciones", { acciones: 0, texto: accionesTexto(0, locale) })}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <button type="button" className="mi-boton-pri" onClick={onAddPosicion}>
            {t("seguimiento_registrar_operacion")}
          </button>
          {horaConsulta && (
            <p className="sg-pie">
              {t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function DetallePosicion({
  cartera, posicion, nombre, colapsandoCompraId, onVolver, onEditarMovimiento, onAddCompra,
}: {
  cartera: CarteraResumen;
  posicion: Posicion;
  nombre: string;
  colapsandoCompraId: string | null;
  onVolver: () => void;
  onEditarMovimiento: (movimiento: Compra) => void;
  onAddCompra: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const precio = precioActual(posicion);
  const hoy = parsearPct(posicion.hoy_pct);
  const totalPct = parsearPct(posicion.total_pct);
  const resultado = resultadoPosicion(posicion);
  const coste = costePosicion(posicion);
  const precioTexto = precio !== null ? dolares(precio, locale) : "-";
  const hoyTexto = hoy !== null ? porcentaje(hoy, 1, locale) : "-";
  const valorTexto = posicion.valor != null ? dolares(Number(posicion.valor), locale) : "-";
  const resultadoUsd = resultado !== null ? dolaresConSigno(resultado, locale) : "-";
  const resultadoPct = totalPct !== null ? porcentaje(totalPct, 1, locale) : "-";
  const realizado = Number(posicion.realizado) || 0;
  const dividendos = Number(posicion.dividendos) || 0;
  const cerrada = Boolean(posicion.cerrada);
  const heroSub = cerrada
    ? `${t("seguimiento_usd_realizado", { usd: dolaresConSigno(realizado, locale) })}${dividendos > 0 ? `\n${t("seguimiento_usd_en_dividendos", { usd: dolaresConSigno(dividendos, locale) })}` : ""}`
    : `${t("seguimiento_usd_abierto", { usd: resultadoUsd })}${(realizado !== 0 || dividendos > 0) ? `\n${t("seguimiento_usd_realizado_div", { usd: dolaresConSigno(realizado + dividendos, locale) })}` : ""}`;
  const movimientos = posicion.movimientos && posicion.movimientos.length > 0
    ? posicion.movimientos
    : posicion.compras;

  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: nombre || posicion.ticker })}>
      <button type="button" className="sg-volver" onClick={onVolver}>
        <IconoSeguimiento glifo="atras" tamano={16} grosor={2.2} />
        <span>{cartera.nombre}</span>
      </button>
      <div className="mi-pag-top">
        <div className="mi-pag-izq">
          <span className="mi-pag-textos">
            <b>{nombre || posicion.ticker}</b>
            <small>
              {t("seguimiento_ticker_precio_hoy", {
                ticker: posicion.ticker,
                precio: precioTexto,
                hoy: hoyTexto,
              })}
            </small>
          </span>
        </div>
      </div>

      <div className="mi-cf">
        {totalPct !== null ? (
          <span className="mi-cifra num">{porcentaje(totalPct, 1, locale)}</span>
        ) : <span className="mi-cifra num">-</span>}
        <span className="mi-cf-texto num" style={{ whiteSpace: "pre-line" }}>{heroSub}</span>
      </div>

      <p className="cu-cab">{t("seguimiento_tu_posicion")}</p>
      <ul className="cu-grupo">
        {cerrada ? (
          <li>
            <div className="cu-celda dato">
              <span>{t("seguimiento_posicion_estado_cerrada")}</span>
              <span className="valor fuerte num">{accionesTexto(posicion.acciones, locale)}</span>
            </div>
          </li>
        ) : (
          <>
            <li>
              <div className="cu-celda dato">
                <span>{t("seguimiento_acciones_label")}</span>
                <span className="valor fuerte num">{accionesTexto(posicion.acciones, locale)}</span>
              </div>
            </li>
            <li>
              <div className="cu-celda dato">
                <span>{t("seguimiento_precio_medio")}</span>
                <span className="valor fuerte num">{dolares(Number(posicion.precio_medio), locale)}</span>
              </div>
            </li>
            <li>
              <div className="cu-celda dato">
                <span>{t("seguimiento_coste_total")}</span>
                <span className="valor fuerte num">{dolares(coste, locale)}</span>
              </div>
            </li>
            <li>
              <div className="cu-celda dato">
                <span>{t("seguimiento_valor_mercado")}</span>
                <span className="valor fuerte num">{valorTexto}</span>
              </div>
            </li>
            <li>
              <div className="cu-celda dato">
                <span>{t("seguimiento_resultado")}</span>
                <span className="valor fuerte num">
                  {t("seguimiento_resultado_junto", { usd: resultadoUsd, pct: resultadoPct })}
                </span>
              </div>
            </li>
          </>
        )}
        {realizado !== 0 && (
          <li>
            <div className="cu-celda dato">
              <span>{t("seguimiento_resultado_realizado")}</span>
              <span className="valor fuerte num">{dolaresConSigno(realizado, locale)}</span>
            </div>
          </li>
        )}
        {dividendos > 0 && (
          <li>
            <div className="cu-celda dato">
              <span>{t("seguimiento_dividendos_cobrados")}</span>
              <span className="valor fuerte num">{dolaresConSigno(dividendos, locale)}</span>
            </div>
          </li>
        )}
        {parsearPct(posicion.peso) !== null && (
          <li>
            <div className="cu-celda dato">
              <span>{t("seguimiento_peso_label")}</span>
              <span className="valor fuerte num">{pesoTexto(parsearPct(posicion.peso)!, locale)}</span>
            </div>
          </li>
        )}
      </ul>

      <p className="cu-cab">{t("seguimiento_movimientos")}</p>
      <ul className="cu-grupo">
        {[...movimientos].reverse().map((m) => {
          const tipoM = (m.tipo ?? "compra") as "compra" | "venta" | "dividendo";
          const tituloMov = tipoM === "dividendo"
            ? t("seguimiento_tipo_dividendo")
            : tipoM === "venta"
              ? `${t("seguimiento_tipo_venta")} · ${t("seguimiento_acciones", { acciones: Number(m.acciones), texto: accionesTexto(m.acciones ?? "", locale) })}`
              : `${t("seguimiento_tipo_compra")} · ${t("seguimiento_acciones", { acciones: Number(m.acciones), texto: accionesTexto(m.acciones ?? "", locale) })}`;
          const subMov = tipoM === "venta" && m.realizado != null
            ? `${fechaLarga(m.fecha, locale)} · ${t("seguimiento_usd_realizado", { usd: dolaresConSigno(Number(m.realizado), locale) })}`
            : fechaLarga(m.fecha, locale);
          const valorMov = tipoM === "dividendo"
            ? dolaresConSigno(Number(m.importe ?? 0), locale)
            : dolares(Number(m.precio ?? 0), locale);
          return (
            <FilaColapsable key={m.id} colapsa={colapsandoCompraId === m.id}>
              <button type="button" className="cu-celda alta sg-compra" data-repone={m.id}
                disabled={colapsandoCompraId === m.id} onClick={() => onEditarMovimiento(m)}>
                <span className="t">
                  <b>{tituloMov}</b>
                  <small>{subMov}</small>
                </span>
                <span className="valor fuerte num">{valorMov}</span>
              </button>
            </FilaColapsable>
          );
        })}
      </ul>
      <p className="cu-pie sg-bloque-pie">{t("seguimiento_compra_ayuda")}</p>
      <button type="button" className="mi-boton-pri" onClick={onAddCompra}>
        {t("seguimiento_registrar_operacion")}
      </button>
    </div>
  );
}

function DetalleCoincidencias({
  cartera, datos, cargando, fallo, movil, horaConsulta, nombres, estrategiaEnlazada,
  onVolver, onComparar, onReintentar, onAbrirPosicion,
}: {
  cartera: CarteraResumen;
  datos: Coincidencias | null;
  cargando: boolean;
  fallo: string | null;
  movil: boolean;
  horaConsulta: string;
  nombres: Record<string, string>;
  estrategiaEnlazada: Estrategia | null;
  onVolver: () => void;
  onComparar: () => void;
  onReintentar: () => void;
  onAbrirPosicion: (ticker: string) => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const pesoOT = (v: string | null | undefined) => {
    const n = parsearPct(v);
    return n === null ? "-" : pesoTexto(n, locale);
  };
  const cabecera = (
    <>
      <div className="mi-top">
        <button type="button" className="mi-volver" aria-label={t("seguimiento_volver")} onClick={onVolver}>
          <IconoSeguimiento glifo="atras" tamano={19} grosor={2} />
          <span>{t("seguimiento_volver")}</span>
        </button>
        <h1>{t("seguimiento_coincidencias")}</h1>
        <span className="mi-top-acciones" />
      </div>
      {movil && (
        <p className="mi-subt" style={{ marginTop: 8 }}>
          {datos?.estrategia_id
            ? t("seguimiento_coin_frente", {
              cartera: cartera.nombre,
              estrategia: datos.estrategia_nombre ?? estrategiaEnlazada?.nombre ?? t("seguimiento_estrategia"),
            })
            : cartera.nombre}
        </p>
      )}
    </>
  );
  if (cargando && !datos) {
    return (
      <div>
        {cabecera}
        <div className="mi-vacio-app sg-vacio-app" aria-hidden="true">
          <span className="sk sk-cifra" />
          <span className="sk sk-linea" />
          <span className="sk sk-linea" />
        </div>
      </div>
    );
  }
  if (fallo || !datos) {
    return (
      <div>
        {cabecera}
        <div className="mi-vacio-app" role="alert">
          <h2>{fallo ?? t("seguimiento_error_cargar")}</h2>
          <button type="button" className="mi-boton-pri" onClick={onReintentar}>
            {t("seguimiento_reintentar")}
          </button>
        </div>
      </div>
    );
  }
  if (!datos.estrategia_id) {
    return (
      <div>
        {cabecera}
        <div className="sg-hueco">
          <h2>{t("seguimiento_coin_titulo_sin")}</h2>
          <p>{t("seguimiento_coin_sin_d")}</p>
          <button type="button" className="mi-boton-pri" onClick={onComparar}>
            {t("seguimiento_elegir_estrategia")}
          </button>
        </div>
      </div>
    );
  }
  const nombreEstrategia = datos.estrategia_nombre ?? estrategiaEnlazada?.nombre ?? t("seguimiento_estrategia");
  const sumaPeso = (lista: Coincidencias["compartidas"]) =>
    lista.reduce((acc, f) => acc + (parsearPct(f.peso_cartera) ?? 0), 0);
  const resumen = [
    {
      clave: "ambas",
      etiqueta: t("seguimiento_coin_en_las_dos"),
      cuenta: datos.compartidas.length,
      peso: sumaPeso(datos.compartidas),
    },
    {
      clave: "suya",
      etiqueta: t("seguimiento_coin_solo_tuya_cab"),
      cuenta: datos.solo_tuya.length,
      peso: sumaPeso(datos.solo_tuya),
    },
    {
      clave: "estrategia",
      etiqueta: t("seguimiento_coin_solo_estrategia_cab", { estrategia: nombreEstrategia }),
      cuenta: datos.solo_estrategia.length,
      peso: null as number | null,
    },
  ];
  const filaSimple = (
    f: Coincidencias["compartidas"][number],
    indice: number,
    conEstrategia: boolean,
  ) => (
    <li key={f.ticker}>
      <button
        type="button"
        className={`fi-emp-fila${indice > 0 ? " sep" : ""}`}
        onClick={() => onAbrirPosicion(f.ticker)}
        style={{ gridTemplateColumns: "minmax(0,1fr) auto", width: "100%" }}
      >
        <span className="fi-emp-izq">
          <b>{nombres[f.ticker] ?? f.nombre ?? f.ticker}</b>
          <small>
            {f.ticker}
            {f.acciones != null ? ` · ${t("seguimiento_acciones", { acciones: Number(f.acciones), texto: accionesTexto(f.acciones, locale) })}` : ""}
          </small>
        </span>
        <span className="sg-peso-par num">
          {conEstrategia
            ? <><b>{pesoOT(f.peso_cartera)}</b> / {pesoOT(f.peso_estrategia)}</>
            : <b>{pesoOT(f.peso_cartera)}</b>}
        </span>
      </button>
    </li>
  );
  return (
    <div>
      {cabecera}
      {!movil && (
        <p className="mi-subt">
          {t("seguimiento_coin_frente", { cartera: cartera.nombre, estrategia: nombreEstrategia })}
        </p>
      )}

      <p className="cu-cab">{t("seguimiento_coin_resumen_cab")}</p>
      <ul className="cu-grupo">
        {resumen.map((r) => (
          <li key={r.clave}>
            <div className="cu-celda dato">
              <span>{r.etiqueta}</span>
              <span className="valor fuerte num">
                {r.cuenta}
                {r.peso !== null ? ` · ${pesoTexto(r.peso, locale)}` : ""}
              </span>
            </div>
          </li>
        ))}
      </ul>

      {datos.compartidas.length === 0 ? (
        <>
          <p className="cu-cab">{t("seguimiento_coin_en_las_dos")}</p>
          <p className="mi-vacio-app" style={{ minHeight: 0, padding: "10px 0 2px" }}>
            {t("seguimiento_coin_ninguna")}
          </p>
        </>
      ) : (
        <>
          <div className="sg-emp-cab">
            <span>{t("seguimiento_coin_en_las_dos")}</span>
            <span>{t("seguimiento_coin_peso_par")}</span>
          </div>
          <ul className="fi-lista-plana">{datos.compartidas.map((f, i) => filaSimple(f, i, true))}</ul>
        </>
      )}

      {datos.solo_tuya.length > 0 && (
        <>
          <div className="sg-emp-cab sg-cerradas-cab">
            <span>{t("seguimiento_coin_solo_tuya_cab")}</span>
            <span>{t("seguimiento_coin_peso_tuyo")}</span>
          </div>
          <ul className="fi-lista-plana">{datos.solo_tuya.map((f, i) => filaSimple(f, i, false))}</ul>
        </>
      )}

      {datos.solo_estrategia.length > 0 && (
        <>
          <div className="sg-emp-cab sg-cerradas-cab">
            <span>{t("seguimiento_coin_solo_estrategia_cab", { estrategia: nombreEstrategia })}</span>
            <span>{t("seguimiento_coin_peso_estrategia")}</span>
          </div>
          <ul className="fi-lista-plana">
            {datos.solo_estrategia.map((f, i) => (
              <li key={f.ticker}>
                <div
                  className={`fi-emp-fila${i > 0 ? " sep" : ""}`}
                  style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}
                >
                  <span className="fi-emp-izq">
                    <b>{nombres[f.ticker] ?? f.nombre ?? f.ticker}</b>
                    <small>
                      {f.ticker}
                      {f.precio != null ? ` · ${dolares(Number(f.precio), locale)}` : ""}
                    </small>
                  </span>
                  <span className="sg-peso-par num">{pesoOT(f.peso_estrategia)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="cu-pie" style={{ marginTop: 22 }}>
        {horaConsulta ? `${t("seguimiento_pie_vivo_hora", { hora: horaConsulta })} ` : ""}
        {t("seguimiento_coin_pie")}
      </p>
    </div>
  );
}

function DetalleLista({
  lista, nombres, precios, movil, horaConsulta, colapsandoTicker, onVolver, onAnadir, onQuitar, onPasar, onOpciones,
}: {
  lista: ListaResumen;
  nombres: Record<string, string>;
  precios: Record<string, PrecioLista>;
  movil: boolean;
  horaConsulta: string;
  colapsandoTicker: string | null;
  onVolver: () => void;
  onAnadir: () => void;
  onQuitar: (ticker: string) => void;
  onPasar: (ticker: string) => void;
  onOpciones: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: lista.nombre })}>
      {movil && (
        <button type="button" className="sg-volver" onClick={onVolver}>
          <IconoSeguimiento glifo="atras" tamano={16} grosor={2.2} />
          <span>{t("seguimiento_volver")}</span>
        </button>
      )}
      <div className="mi-pag-top">
        <div className="mi-pag-izq">
          <TileSeguimiento tipo="lista" tamano={54} />
          <span className="mi-pag-textos">
            <b>{lista.nombre}</b>
            <small>{t("seguimiento_lista_sub", { count: lista.empresas })}</small>
          </span>
        </div>
        <button type="button" className="sg-more" aria-label={t("seguimiento_opciones")} onClick={onOpciones}>
          <IconoMas />
        </button>
      </div>
      <div className="sg-emp-cab">
        <span>{t("seguimiento_empresa")}</span>
        <span>{t("seguimiento_variacion_hoy")}</span>
      </div>
      <ul className="fi-lista-plana">
        {lista.items.map((ticker, i) => {
          const nombre = nombres[ticker] ?? ticker;
          const dato = precios[ticker.toUpperCase()];
          const precio = dato?.precio ?? null;
          const hoy = dato?.hoy ?? null;
          const clase = hoy === null ? "" : hoy >= 0 ? "bien" : "mal";
          const sub = precio !== null
            ? t("seguimiento_ticker_precio", { ticker, precio: dolares(precio, locale) })
            : ticker;
          return (
            <FilaColapsable key={ticker} colapsa={colapsandoTicker === ticker}>
              <div className={`fi-emp-fila${i > 0 ? " sep" : ""}`}>
                <span className="fi-emp-izq">
                  <b>{nombre}</b>
                  <small>{sub}</small>
                </span>
                <span className={`lv-pildora num${clase ? ` ${clase}` : " neutro"}`}>
                  {hoy === null ? "-" : porcentaje(hoy, 1, locale)}
                </span>
                <button
                  type="button"
                  className="sg-pasar"
                  aria-label={`${t("seguimiento_pasar_a_cartera")}: ${nombre}`}
                  onClick={() => onPasar(ticker)}
                >
                  <IconoSeguimiento glifo="mas" tamano={20} grosor={2.2} />
                </button>
                <button
                  type="button"
                  className="sg-quita"
                  data-repone={ticker}
                  disabled={colapsandoTicker === ticker}
                  aria-label={t("seguimiento_quitar_empresa", { nombre })}
                  onClick={() => onQuitar(ticker)}
                >
                  <IconoSeguimiento glifo="borrar" tamano={18} />
                </button>
              </div>
            </FilaColapsable>
          );
        })}
      </ul>
      <button type="button" className="mi-boton-pri" onClick={onAnadir}>
        {t("seguimiento_anadir_empresa")}
      </button>
      {horaConsulta && (
        <p className="sg-pie">{t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}</p>
      )}
    </div>
  );
}

export type VistaSeguimientoProps = {
  escritorio: boolean;
  estrategias: readonly Estrategia[];
  avisar: (texto: string, error?: boolean) => void;
  abrirNuevo: boolean;
  onCerrarNuevo: () => void;
  selectorVista?: ReactNode;
  onAbrirNuevo?: () => void;
  carteraInicial?: string | null;
  listaInicial?: string | null;
  onSeleccionCambio?: (seleccion: Seleccion | null) => void;
};

export function VistaSeguimiento({
  escritorio, estrategias, avisar, abrirNuevo, onCerrarNuevo, selectorVista,
  onAbrirNuevo, carteraInicial, listaInicial, onSeleccionCambio,
}: VistaSeguimientoProps) {
  const t = useTranslations();
  const { confirmar, dialogo } = useConfirmar();

  const resumenHook = useCache<SeguimientoResumen | string>(
    "seguimiento:resumen", getResumenSeguimiento, 120_000,
  );
  const resumen = esResumen(resumenHook.datos) ? resumenHook.datos : null;
  const carteras = resumen?.carteras ?? [];
  const listas = resumen?.listas ?? [];

  const [seleccion, setSeleccion] = useState<Seleccion | null>(() => (
    carteraInicial ? { tipo: "cartera", id: carteraInicial }
      : listaInicial ? { tipo: "lista", id: listaInicial }
        : null
  ));
  const [posicionTicker, setPosicionTicker] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<PeriodoSerie>("total");
  const [modoPos, setModoPos] = useState<"diario" | "total">("diario");
  const montado = useSyncExternalStore(() => () => undefined, () => true, () => false);
  const [crearLocal, setCrearLocal] = useState(false);
  const [pasarTicker, setPasarTicker] = useState<string | null>(null);
  const [hojaCrear, setHojaCrear] = useState<"cartera" | "lista" | "importar" | null>(null);
  const [hojaCartera, setHojaCartera] = useState(false);
  const [hojaLista, setHojaLista] = useState(false);
  const [hojaComparar, setHojaComparar] = useState(false);
  const [hojaAddPosicion, setHojaAddPosicion] = useState(false);
  const [hojaPeriodo, setHojaPeriodo] = useState(false);
  const [verCoincidencias, setVerCoincidencias] = useState(false);
  const [hojaAddCompra, setHojaAddCompra] = useState(false);
  const [hojaAddEmpresa, setHojaAddEmpresa] = useState(false);
  const [hojaEditarCompra, setHojaEditarCompra] = useState<Compra | null>(null);
  const [pendiente, setPendiente] = useState<BorradoPendiente | null>(null);
  const [enCurso, setEnCurso] = useState<BorradoPendiente[]>([]);
  const pendienteRef = useRef<BorradoPendiente | null>(null);
  const enCursoRef = useRef<BorradoPendiente[]>([]);
  const enviadosRef = useRef<Set<number>>(new Set());
  const vivoRef = useRef(true);
  const temporizadorRef = useRef<number | null>(null);
  const temporizadorColapsoRef = useRef<number | null>(null);
  const tokenRef = useRef<string | null>(null);
  const vezRef = useRef(0);
  const [ultimoDetalle, setUltimoDetalle] = useState<{ id: string; detalle: CarteraDetalle } | null>(null);
  const [ultimaSerie, setUltimaSerie] = useState<{ clave: string; serie: SerieCartera } | null>(null);

  const seleccionValida: Seleccion | null = seleccion
    ? (seleccion.tipo === "cartera"
      ? (carteras.some((c) => c.id === seleccion.id) ? seleccion : null)
      : (listas.some((l) => l.id === seleccion.id) ? seleccion : null))
    : null;
  const primera: Seleccion | null = carteras.length > 0
    ? { tipo: "cartera", id: carteras[0]!.id }
    : listas.length > 0
      ? { tipo: "lista", id: listas[0]!.id }
      : null;
  const activa = escritorio ? (seleccionValida ?? primera) : seleccionValida;
  const carteraActiva = activa?.tipo === "cartera" ? carteras.find((c) => c.id === activa.id) ?? null : null;
  const listaActiva = activa?.tipo === "lista" ? listas.find((l) => l.id === activa.id) ?? null : null;
  const carteraId = activa?.tipo === "cartera" ? activa.id : null;

  const detalleHook = useCache<CarteraDetalle | string>(
    carteraId ? `seguimiento:cartera:${carteraId}` : null,
    (senal) => getDetalleCartera(carteraId as string, senal),
    120_000,
  );
  // En total la serie ya viene en el detalle: solo se pide la de semana o la del mes.
  const serieHook = useCache<SerieCartera | string>(
    carteraId && periodo !== "total" ? `seguimiento:serie:${carteraId}:${periodo}` : null,
    (senal) => getSerieCartera(carteraId as string, periodo, senal),
    120_000,
  );
  const coincHook = useCache<Coincidencias | string>(
    carteraId && carteraActiva?.estrategia_id ? `seguimiento:coin:${carteraId}` : null,
    (senal) => getCoincidencias(carteraId as string, senal),
    120_000,
  );
  const coincDatos = coincHook.datos && typeof coincHook.datos === "object"
    && "compartidas" in coincHook.datos ? coincHook.datos : null;
  const coinResumen: CoinResumen | null = coincDatos?.estrategia_id ? {
    compartidas: coincDatos.compartidas.length,
    soloTuya: coincDatos.solo_tuya.length,
    soloEstrategia: coincDatos.solo_estrategia.length,
    totalEstrategia: coincDatos.compartidas.length + coincDatos.solo_estrategia.length,
  } : null;
  const detalle = esDetalle(detalleHook.datos) ? detalleHook.datos : null;
  const serie = esSerie(serieHook.datos) ? serieHook.datos : null;
  if (detalle && carteraId && ultimoDetalle?.detalle !== detalle) {
    setUltimoDetalle({ id: carteraId, detalle });
  }
  if (serie && carteraId && ultimaSerie?.serie !== serie) {
    setUltimaSerie({ clave: `${carteraId}:${periodo}`, serie });
  }
  // Lo que se ve se queda hasta que llegue lo nuevo: nada de huecos al refrescar (B30).
  const detalleVisible = detalle
    ?? (detalleHook.cargando && ultimoDetalle?.id === carteraId
      ? ultimoDetalle.detalle
      : null);
  const serieVisible = periodo === "total"
    ? (detalleVisible?.serie ?? null)
    : (serie
      ?? (serieHook.cargando && ultimaSerie?.clave === `${carteraId}:${periodo}`
        ? ultimaSerie.serie
        : null));
  const detalleError = (detalleHook.fallo || typeof detalleHook.datos === "string")
    && detalle === null && detalleVisible === null;

  const nombresApi: Record<string, string> = {};
  for (const cartera of carteras) {
    for (const p of cartera.posiciones ?? []) {
      if (p.nombre) nombresApi[p.ticker.toUpperCase()] = p.nombre;
    }
  }
  if (detalleVisible) {
    for (const p of detalleVisible.posiciones) {
      if (p.nombre) nombresApi[p.ticker.toUpperCase()] = p.nombre;
    }
  }
  if (listaActiva) {
    for (const p of listaActiva.precios ?? []) {
      if (p.nombre) nombresApi[p.ticker.toUpperCase()] = p.nombre;
    }
  }
  const tickersNombres: string[] = [];
  if (detalleVisible) {
    for (const p of detalleVisible.posiciones) {
      if (!nombresApi[p.ticker.toUpperCase()]) tickersNombres.push(p.ticker);
    }
  }
  if (listaActiva) {
    tickersNombres.push(...listaActiva.items.filter(
      (ticker) => !nombresApi[ticker.toUpperCase()],
    ));
  }
  if (posicionTicker && !nombresApi[posicionTicker.toUpperCase()]) {
    tickersNombres.push(posicionTicker);
  }
  const nombresBuscados = useNombresEmpresas(tickersNombres);
  const nombres = { ...nombresBuscados, ...nombresApi };

  const estrategiaEnlazada = carteraActiva?.estrategia_id
    ? estrategias.find((e) => e.id === carteraActiva.estrategia_id) ?? null
    : null;
  const horaConsulta = carteraActiva
    ? (detalle?.hora_consulta ?? resumen?.hora_consulta ?? "")
    : (resumen?.hora_consulta ?? "");

  const refrescarCartera = () => {
    // La serie de semana o mes puede quedar en caché sin hook montado (periodo Total):
    // se invalida siempre, no solo cuando se está viendo.
    if (carteraId) {
      invalidar(
        `seguimiento:serie:${carteraId}:semana`,
        `seguimiento:serie:${carteraId}:mes`,
        `seguimiento:serie:${carteraId}:total`,
        `seguimiento:coin:${carteraId}`,
      );
    }
    detalleHook.refrescar();
    serieHook.refrescar();
    coincHook.refrescar();
    resumenHook.refrescar();
  };

  const refrescarTodo = () => {
    resumenHook.refrescar();
  };

  // Borrados con deshacer: el DELETE sale a los 5 s, al empezar otro borrado, al salir de la
  // vista o al cerrar u ocultar la pestaña. Deshacer no envía nada y la fila vuelve tal cual.
  const fijarPendiente = (p: BorradoPendiente | null) => {
    pendienteRef.current = p;
    setPendiente(p);
  };
  const limpiarTemporizadores = () => {
    if (temporizadorRef.current !== null) window.clearTimeout(temporizadorRef.current);
    if (temporizadorColapsoRef.current !== null) window.clearTimeout(temporizadorColapsoRef.current);
    temporizadorRef.current = null;
    temporizadorColapsoRef.current = null;
  };

  // Lo enviado pasa a su propia lista hasta responder: la caché aún puede traer la fila vieja.
  const fijarEnCurso = (siguiente: BorradoPendiente[]) => {
    enCursoRef.current = siguiente;
    setEnCurso(siguiente);
  };
  const marcarEnviando = (p: BorradoPendiente): boolean => {
    if (enviadosRef.current.has(p.vez) || pendienteRef.current?.vez !== p.vez) return false;
    enviadosRef.current.add(p.vez);
    limpiarTemporizadores();
    fijarPendiente(null);
    fijarEnCurso([...enCursoRef.current, { ...p, fase: "enviando" }]);
    return true;
  };
  const terminarEnvio = (p: BorradoPendiente, error: string | null) => {
    enviadosRef.current.delete(p.vez);
    fijarEnCurso(enCursoRef.current.filter((b) => b.vez !== p.vez));
    if (error) {
      if (vivoRef.current) avisar(error, true);
      return;
    }
    // Se invalidan las claves del borrado, no las de la vista actual: pudo cambiar entretanto.
    if (p.tipo === "empresa") {
      // Quitar de una lista no toca carteras, pero sus series y coincidencias se refrescan igual.
      const claves = ["seguimiento:resumen"];
      for (const cartera of resumen?.carteras ?? []) {
        claves.push(
          `seguimiento:serie:${cartera.id}:semana`,
          `seguimiento:serie:${cartera.id}:mes`,
          `seguimiento:serie:${cartera.id}:total`,
          `seguimiento:coin:${cartera.id}`,
        );
      }
      invalidar(...claves);
      if (vivoRef.current) avisar(t("seguimiento_empresa_quitada"));
    } else {
      invalidar(
        `seguimiento:cartera:${p.carteraId}`,
        `seguimiento:serie:${p.carteraId}:total`,
        `seguimiento:serie:${p.carteraId}:semana`,
        `seguimiento:serie:${p.carteraId}:mes`,
        `seguimiento:coin:${p.carteraId}`,
        "seguimiento:resumen",
      );
      if (vivoRef.current) {
        avisar(t(p.tipoMov && p.tipoMov !== "compra"
          ? "seguimiento_movimiento_eliminado"
          : "seguimiento_compra_eliminada"));
      }
    }
  };

  const enviarPendiente = async (p: BorradoPendiente) => {
    if (!marcarEnviando(p)) return;
    let error: string | null = null;
    try {
      const r = p.tipo === "empresa"
        ? await quitarItem(p.listaId, p.ticker)
        : await borrarMovimiento(p.carteraId, p.compraId);
      if (typeof r === "string") error = r;
      else if (!r.ok) error = t("seguimiento_error_generico");
    } catch {
      error = t("seguimiento_error_generico");
    }
    terminarEnvio(p, error);
  };

  const enviarPendienteKeepalive = (p: BorradoPendiente): Promise<void> => {
    if (!marcarEnviando(p)) return Promise.resolve();
    // Con la pestaña cerrándose no da tiempo a pedir la sesión: se usa la ya conocida.
    const enviar = (token: string | null): Promise<Response> => (p.tipo === "empresa"
      ? quitarItemKeepalive(p.listaId, p.ticker, token)
      : borrarMovimientoKeepalive(p.carteraId, p.compraId, token));
    const promesa = tokenRef.current
      ? enviar(tokenRef.current)
      : tokenSesion().then((s) => enviar(s?.token ?? null)).catch(() => enviar(null));
    return promesa
      .then((res) => terminarEnvio(p, res.ok ? null : t("seguimiento_error_generico")))
      .catch(() => terminarEnvio(p, t("seguimiento_error_generico")));
  };
  const enviarKeepaliveRef = useRef(enviarPendienteKeepalive);
  useEffect(() => { enviarKeepaliveRef.current = enviarPendienteKeepalive; });

  useEffect(() => {
    vivoRef.current = true;
    return () => { vivoRef.current = false; };
  }, []);

  useEffect(() => {
    const alSalir = () => {
      const p = pendienteRef.current;
      if (p) void enviarKeepaliveRef.current(p);
    };
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === "hidden") alSalir();
    };
    window.addEventListener("pagehide", alSalir);
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      alSalir();
      vivoRef.current = false;
      window.removeEventListener("pagehide", alSalir);
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, []);

  // El anterior sale sin esperar su respuesta: este colapsa ya y aquel sigue oculto en curso.
  const empezarBorrado = (
    datos: { tipo: "empresa"; listaId: string; ticker: string; nombre: string }
    | { tipo: "compra"; carteraId: string; compraId: string; tipoMov?: string },
  ) => {
    const anterior = pendienteRef.current;
    if (anterior) void enviarPendiente(anterior);
    vezRef.current += 1;
    const nuevo: BorradoPendiente = { ...datos, vez: vezRef.current, fase: "colapsando" };
    limpiarTemporizadores();
    fijarPendiente(nuevo);
    void tokenSesion().then((s) => { if (s) tokenRef.current = s.token; }).catch(() => {});
    temporizadorColapsoRef.current = window.setTimeout(() => {
      if (pendienteRef.current?.vez === nuevo.vez) fijarPendiente({ ...nuevo, fase: "oculto" });
    }, movimientoReducido() ? 0 : DURACION_COLAPSO);
    temporizadorRef.current = window.setTimeout(() => { void enviarPendiente(nuevo); }, PLAZO_DESHACER);
  };

  const deshacerBorrado = () => {
    const p = pendienteRef.current;
    if (!p || p.fase === "enviando") return;
    limpiarTemporizadores();
    fijarPendiente(null);
    const clave = p.tipo === "empresa" ? p.ticker : p.compraId;
    requestAnimationFrame(() => {
      const boton = [...document.querySelectorAll<HTMLButtonElement>("button[data-repone]")]
        .find((b) => b.dataset.repone === clave);
      boton?.focus();
    });
  };

  // Tocar Mías en la barra o atrás/adelante cambia la URL sin pasar por seleccionar():
  // la selección y las subpantallas se resincronizan con lo que diga la dirección.
  const inicialUrlRef = useRef(`${carteraInicial ?? ""}|${listaInicial ?? ""}`);
  useEffect(() => {
    const clave = `${carteraInicial ?? ""}|${listaInicial ?? ""}`;
    if (inicialUrlRef.current === clave) return;
    inicialUrlRef.current = clave;
    setVerCoincidencias(false);
    setPosicionTicker(null);
    setSeleccion(carteraInicial
      ? { tipo: "cartera", id: carteraInicial }
      : listaInicial
        ? { tipo: "lista", id: listaInicial }
        : null);
  }, [carteraInicial, listaInicial]);

  const seleccionar = (tipo: "cartera" | "lista", id: string) => {
    const p = pendienteRef.current;
    if (p) void enviarPendienteKeepalive(p);
    const siguiente: Seleccion = { tipo, id };
    setSeleccion(siguiente);
    onSeleccionCambio?.(siguiente);
    setPosicionTicker(null);
    setVerCoincidencias(false);
    setPeriodo("total");
    setModoPos("diario");
  };

  const volverLista = () => {
    const p = pendienteRef.current;
    if (p) void enviarPendienteKeepalive(p);
    setSeleccion(null);
    onSeleccionCambio?.(null);
    setPosicionTicker(null);
    setVerCoincidencias(false);
    setPeriodo("total");
  };

  const abrirCrear = () => {
    if (onAbrirNuevo) onAbrirNuevo();
    else setCrearLocal(true);
  };

  const alCerrarHojaYRefrescar = () => {
    refrescarTodo();
  };

  const guardarCartera = (id: string) => {
    refrescarTodo();
    seleccionar("cartera", id);
  };

  const guardarLista = (id: string) => {
    refrescarTodo();
    seleccionar("lista", id);
  };

  const eliminarCartera = async (cartera: CarteraResumen) => {
    const ok = await confirmar({
      titulo: t("seguimiento_borrar_t", { nombre: cartera.nombre }),
      texto: t("seguimiento_borrar_d"),
      aceptar: t("seguimiento_eliminar_cartera"),
      peligro: true,
    });
    if (!ok) return;
    const r = await borrarCartera(cartera.id);
    if (typeof r === "string") {
      avisar(r, true);
      return;
    }
    avisar(t("seguimiento_cartera_eliminada"));
    setHojaCartera(false);
    setSeleccion(null);
    onSeleccionCambio?.(null);
    invalidar(
      `seguimiento:cartera:${cartera.id}`,
      `seguimiento:serie:${cartera.id}:semana`,
      `seguimiento:serie:${cartera.id}:mes`,
      `seguimiento:serie:${cartera.id}:total`,
      `seguimiento:coin:${cartera.id}`,
    );
    setPosicionTicker(null);
    refrescarTodo();
  };

  const eliminarLista = async (lista: ListaResumen) => {
    const ok = await confirmar({
      titulo: t("seguimiento_borrar_t", { nombre: lista.nombre }),
      texto: t("seguimiento_borrar_d"),
      aceptar: t("seguimiento_eliminar_lista"),
      peligro: true,
    });
    if (!ok) return;
    const r = await borrarLista(lista.id);
    if (typeof r === "string") {
      avisar(r, true);
      return;
    }
    avisar(t("seguimiento_lista_eliminada"));
    setHojaLista(false);
    setSeleccion(null);
    onSeleccionCambio?.(null);
    setPosicionTicker(null);
    refrescarTodo();
  };

  const eliminarMovimiento = (movimiento: Compra) => {
    if (!carteraId) return;
    setHojaEditarCompra(null);
    void empezarBorrado({
      tipo: "compra", carteraId, compraId: movimiento.id,
      tipoMov: movimiento.tipo ?? "compra",
    });
  };

  const quitarEmpresa = (ticker: string) => {
    if (!listaActiva) return;
    void empezarBorrado({
      tipo: "empresa", listaId: listaActiva.id, ticker, nombre: nombres[ticker] ?? ticker,
    });
  };

  const importada = (nuevoId: string) => {
    // El detalle de esa cartera puede estar cacheado de antes: se invalida al momento.
    invalidar(
      `seguimiento:cartera:${nuevoId}`,
      `seguimiento:serie:${nuevoId}:semana`,
      `seguimiento:serie:${nuevoId}:mes`,
      `seguimiento:serie:${nuevoId}:total`,
      `seguimiento:coin:${nuevoId}`,
    );
    refrescarTodo();
    seleccionar("cartera", nuevoId);
  };

  const posicionSel = posicionTicker && detalleVisible
    ? detalleVisible.posiciones.find((p) => p.ticker === posicionTicker) ?? null
    : null;
  // Ocultan a la vez lo deshacible ya colapsado y lo enviado aún sin respuesta, cada uno en
  // su lista o cartera: la caché vieja no repone ninguna fila mientras tanto.
  const tickersOcultos = new Set<string>();
  if (listaActiva) {
    for (const b of enCurso) {
      if (b.tipo === "empresa" && b.listaId === listaActiva.id) tickersOcultos.add(b.ticker);
    }
    if (pendiente?.tipo === "empresa" && pendiente.fase === "oculto"
      && pendiente.listaId === listaActiva.id) tickersOcultos.add(pendiente.ticker);
  }
  const listaVisible = listaActiva && tickersOcultos.size > 0
    ? {
      ...listaActiva,
      items: listaActiva.items.filter((ticker) => !tickersOcultos.has(ticker)),
      empresas: Math.max(0, listaActiva.items.length
        - listaActiva.items.filter((ticker) => tickersOcultos.has(ticker)).length),
    }
    : listaActiva;
  const comprasOcultas = new Set<string>();
  if (carteraActiva) {
    for (const b of enCurso) {
      if (b.tipo === "compra" && b.carteraId === carteraActiva.id) comprasOcultas.add(b.compraId);
    }
    if (pendiente?.tipo === "compra" && pendiente.fase === "oculto"
      && pendiente.carteraId === carteraActiva.id) comprasOcultas.add(pendiente.compraId);
  }
  const posicionVisible = posicionSel && comprasOcultas.size > 0
    ? posicionSinMovimientos(posicionSel, comprasOcultas)
    : posicionSel;
  const avisoDeshacer = pendiente && pendiente.fase !== "enviando" ? (
    <AvisoDeshacer
      texto={pendiente.tipo === "empresa"
        ? t("seguimiento_empresa_quitada")
        : pendiente.tipo === "compra" && pendiente.tipoMov && pendiente.tipoMov !== "compra"
          ? t("seguimiento_movimiento_eliminado")
          : t("seguimiento_compra_quitada")}
      alDeshacer={deshacerBorrado} />
  ) : null;
  const nombrePosicionSel = posicionTicker
    ? (nombres[posicionTicker] ?? posicionTicker)
    : "";

  const hojas = (
    <>
      {(abrirNuevo || crearLocal) && (
        <HojaCrear
          abierta
          onCerrar={() => { onCerrarNuevo(); setCrearLocal(false); }}
          onElegir={(tipo) => { setCrearLocal(false); setHojaCrear(tipo); }}
        />
      )}
      {(hojaCrear === "cartera" || hojaCartera) && (
        <HojaCartera
          abierta
          onCerrar={() => { setHojaCrear(null); setHojaCartera(false); }}
          estrategias={estrategias}
          cartera={hojaCartera && carteraActiva ? {
            id: carteraActiva.id,
            nombre: carteraActiva.nombre,
            estrategia_id: carteraActiva.estrategia_id,
          } : null}
          onGuardada={(id, nombre) => {
            if (hojaCartera) {
              // Cambiar la estrategia enlazada cambia detalle y serie, no solo el resumen.
              refrescarCartera();
              void nombre;
            } else {
              guardarCartera(id);
            }
          }}
          onEliminar={hojaCartera && carteraActiva ? () => eliminarCartera(carteraActiva) : undefined}
          onAvisar={avisar}
        />
      )}
      {(hojaCrear === "lista" || hojaLista) && (
        <HojaLista
          abierta
          onCerrar={() => { setHojaCrear(null); setHojaLista(false); }}
          lista={hojaLista && listaActiva ? { id: listaActiva.id, nombre: listaActiva.nombre } : null}
          onGuardada={(id, nombre) => {
            if (hojaLista) {
              refrescarTodo();
              void nombre;
            } else {
              guardarLista(id);
            }
          }}
          onEliminar={hojaLista && listaActiva ? () => eliminarLista(listaActiva) : undefined}
          onAvisar={avisar}
        />
      )}
      {hojaComparar && carteraActiva && (
        <HojaComparar
          abierta
          onCerrar={() => setHojaComparar(false)}
          carteraId={carteraActiva.id}
          estrategias={estrategias}
          estrategiaActual={carteraActiva.estrategia_id}
          onGuardada={() => { refrescarCartera(); }}
          onAvisar={avisar}
        />
      )}
      {hojaAddPosicion && carteraActiva && (
        <HojaMovimiento
          abierta
          onCerrar={() => setHojaAddPosicion(false)}
          carteraId={carteraActiva.id}
          posiciones={detalleVisible?.posiciones}
          onAnadida={refrescarCartera}
          onAvisar={avisar}
        />
      )}
      {hojaPeriodo && carteraActiva && (
        <HojaPeriodo
          abierta
          onCerrar={() => setHojaPeriodo(false)}
          periodo={periodo}
          fechaInicio={detalleVisible?.serie?.inicio ?? serieVisible?.d?.[0] ?? null}
          onElegir={setPeriodo}
        />
      )}
      {hojaAddCompra && carteraActiva && posicionTicker && (
        <HojaMovimiento
          abierta
          onCerrar={() => setHojaAddCompra(false)}
          carteraId={carteraActiva.id}
          ticker={posicionTicker}
          nombre={nombrePosicionSel}
          accionesDisponibles={posicionVisible ? Number(posicionVisible.acciones) : null}
          precioMedio={posicionVisible ? Number(posicionVisible.precio_medio) : null}
          onAnadida={refrescarCartera}
          onAvisar={avisar}
        />
      )}
      {hojaEditarCompra && carteraActiva && posicionTicker && (
        <HojaEditarCompra
          abierta
          onCerrar={() => setHojaEditarCompra(null)}
          carteraId={carteraActiva.id}
          ticker={posicionTicker}
          nombre={nombrePosicionSel}
          compra={hojaEditarCompra}
          onGuardada={refrescarCartera}
          onEliminar={() => eliminarMovimiento(hojaEditarCompra)}
          onAvisar={avisar}
        />
      )}
      {hojaAddEmpresa && listaActiva && (
        <HojaAnadirEmpresa
          abierta
          onCerrar={() => setHojaAddEmpresa(false)}
          listaId={listaActiva.id}
          existentes={listaActiva.items}
          onAnadida={alCerrarHojaYRefrescar}
          onAvisar={avisar}
        />
      )}
      {hojaCrear === "importar" && (
        <HojaImportar
          abierta
          onCerrar={() => setHojaCrear(null)}
          carteras={carteras}
          onImportada={importada}
          onAvisar={avisar}
        />
      )}
      {pasarTicker && (
        <HojaAddPosicion
          abierta
          onCerrar={() => setPasarTicker(null)}
          carteras={carteras}
          tickerInicial={pasarTicker}
          nombreInicial={nombres[pasarTicker] ?? pasarTicker}
          onAnadida={(cid) => {
            invalidar(
              `seguimiento:cartera:${cid}`,
              `seguimiento:serie:${cid}:semana`,
              `seguimiento:serie:${cid}:total`,
            );
            refrescarTodo();
          }}
          onAvisar={avisar}
        />
      )}
    </>
  );

  // Dentro de main.mi: las reglas de hoja cuelgan de .lg .mi y fuera pierden el estilo.
  const destinoPortal = montado
    ? (document.querySelector(".lg .mi") ?? document.querySelector(".lg") ?? document.body)
    : null;
  const hojasPortal = destinoPortal ? createPortal(hojas, destinoPortal) : hojas;
  const dialogoPortal = destinoPortal ? createPortal(dialogo, destinoPortal) : dialogo;

  if (!resumen && !resumenHook.fallo && typeof resumenHook.datos !== "string") {
    const esqueleto = (
      <div className="mi-vacio-app" role="status" aria-live="polite">
        <span className="sr-only">{t("seguimiento_cargando")}</span>
        <div aria-hidden="true">
          <span className="esqueleto-bloque mi-esq-cuenta" />
          <span className="esqueleto-bloque mi-esq-cab" />
          <span className="esqueleto-bloque" style={{ display: "block", width: "100%", height: 180, marginTop: 20, borderRadius: 12 }} />
        </div>
      </div>
    );
    return escritorio ? (
      <div className="mi-desk">
        <div className="mi-desk-barra">{selectorVista}</div>
        {esqueleto}
        {avisoDeshacer}
      </div>
    ) : <>{esqueleto}{avisoDeshacer}</>;
  }

  if (!resumen) {
    const mensaje = typeof resumenHook.datos === "string" ? resumenHook.datos : "";
    const error = (
      <div className="mi-vacio-app" role="alert">
        <h2>{t("seguimiento_error_cargar")}</h2>
        {mensaje && <p>{mensaje}</p>}
        <button type="button" className="mi-boton-pri" onClick={resumenHook.refrescar}>
          {t("seguimiento_reintentar")}
        </button>
      </div>
    );
    return escritorio ? (
      <div className="mi-desk">
        <div className="mi-desk-barra">{selectorVista}</div>
        {error}
        {avisoDeshacer}
      </div>
    ) : <>{error}{avisoDeshacer}</>;
  }

  const detalleActivo = (() => {
    if (activa?.tipo === "lista" && listaVisible) {
      return (
        <DetalleLista
          lista={listaVisible}
          nombres={nombres}
          precios={Object.fromEntries(
            (listaVisible.precios ?? []).map((p) => [p.ticker.toUpperCase(), {
              precio: p.precio != null ? Number(p.precio) : null,
              hoy: p.hoy_pct != null ? Number(p.hoy_pct) : null,
            }]),
          )}
          movil={!escritorio}
          horaConsulta={horaConsulta}
          colapsandoTicker={pendiente?.tipo === "empresa" && pendiente.fase === "colapsando"
            && pendiente.listaId === listaVisible.id ? pendiente.ticker : null}
          onVolver={volverLista}
          onAnadir={() => setHojaAddEmpresa(true)}
          onQuitar={quitarEmpresa}
          onPasar={(ticker) => setPasarTicker(ticker)}
          onOpciones={() => setHojaLista(true)}
        />
      );
    }
    if (carteraActiva) {
      if (verCoincidencias && !posicionTicker) {
        return (
          <DetalleCoincidencias
            cartera={carteraActiva}
            datos={coincDatos}
            cargando={coincHook.cargando}
            fallo={typeof coincHook.datos === "string"
              ? coincHook.datos
              : coincHook.fallo ? t("seguimiento_error_cargar") : null}
            movil={!escritorio}
            horaConsulta={horaConsulta}
            nombres={nombres}
            estrategiaEnlazada={estrategiaEnlazada}
            onVolver={() => setVerCoincidencias(false)}
            onComparar={() => setHojaComparar(true)}
            onReintentar={refrescarCartera}
            onAbrirPosicion={(ticker) => setPosicionTicker(ticker)}
          />
        );
      }
      if (posicionTicker && posicionVisible) {
        return (
          <DetallePosicion
            cartera={carteraActiva}
            posicion={posicionVisible}
            nombre={nombrePosicionSel}
            colapsandoCompraId={pendiente?.tipo === "compra" && pendiente.fase === "colapsando"
              && pendiente.carteraId === carteraActiva.id ? pendiente.compraId : null}
            onVolver={() => setPosicionTicker(null)}
            onEditarMovimiento={(movimiento) => setHojaEditarCompra(movimiento)}
            onAddCompra={() => setHojaAddCompra(true)}
          />
        );
      }
      return (
        <DetalleCartera
          cartera={carteraActiva}
          detalle={detalleVisible}
          serie={serieVisible}
          periodo={periodo}
          modoPos={modoPos}
          nombres={nombres}
          estrategiaEnlazada={estrategiaEnlazada}
          movil={!escritorio}
          horaConsulta={horaConsulta}
          detalleError={detalleError}
          onReintentar={refrescarCartera}
          coinResumen={coinResumen}
          onVolver={volverLista}
          onAbrirPeriodo={() => setHojaPeriodo(true)}
          onModo={setModoPos}
          onComparar={() => setHojaComparar(true)}
          onAbrirPosicion={setPosicionTicker}
          onAddPosicion={() => setHojaAddPosicion(true)}
          onOpciones={() => setHojaCartera(true)}
          onImportar={() => setHojaCrear("importar")}
          onVerCoincidencias={() => setVerCoincidencias(true)}
        />
      );
    }
    return null;
  })();

  if (escritorio) {
    const vacio = carteras.length === 0 && listas.length === 0;
    return (
      <>
        <div className="mi-desk">
          <div className="mi-desk-barra">
            {selectorVista}
            <div className="mi-desk-meta">
              <span>{t("seguimiento_resumen_desk", { carteras: carteras.length, listas: listas.length })}</span>
            </div>
          </div>
          {vacio ? (
            <div className="sg-hueco">
              <h2>{t("seguimiento_vacia_t")}</h2>
              <p>{t("seguimiento_vacia_d")}</p>
              <button type="button" className="mi-boton-pri" onClick={abrirCrear}>
                {t("seguimiento_vacia_boton")}
              </button>
            </div>
          ) : (
            <div className="mi-md">
              <MaestroSeguimiento
                carteras={carteras}
                listas={listas}
                activa={activa}
                horaConsulta={resumen.hora_consulta}
                onSeleccionar={seleccionar}
              />
              <section
                className="mi-detalle"
                aria-label={t("seguimiento_detalle_aria", {
                  nombre: carteraActiva?.nombre ?? listaActiva?.nombre ?? "",
                })}
              >
                <div className="mi-detalle-halo" aria-hidden="true" />
                <div className="fi mi sg-detalle-fi">{detalleActivo}</div>
              </section>
            </div>
          )}
        </div>
        {hojasPortal}
        {dialogoPortal}
        {avisoDeshacer}
      </>
    );
  }

  return (
    <>
      <div className="fi lv-principal sg-movil">
        {activa ? detalleActivo : (
          <ListaSeguimiento
            carteras={carteras}
            listas={listas}
            horaConsulta={resumen.hora_consulta}
            onAbrir={seleccionar}
            onCrear={abrirCrear}
          />
        )}
      </div>
      {hojasPortal}
      {dialogoPortal}
      {avisoDeshacer}
    </>
  );
}
