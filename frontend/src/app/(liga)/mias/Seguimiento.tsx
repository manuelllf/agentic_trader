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
  HojaCompra,
  HojaCrear,
  HojaEditarCompra,
  HojaImportar,
  HojaLista,
} from "./HojasSeguimiento";
import { IconoMas, IconoSeguimiento, TileSeguimiento } from "./IconosSeguimiento";
import { useNombresEmpresas } from "./nombres";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { tokenSesion } from "@/lib/liga/supabase";
import {
  borrarCartera,
  borrarCompra,
  borrarCompraKeepalive,
  borrarLista,
  getDetalleCartera,
  getResumenSeguimiento,
  getSerieCartera,
  quitarItem,
  quitarItemKeepalive,
  type CarteraDetalle,
  type CarteraResumen,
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
  parsearPct,
  porcentajeSeguimiento as porcentaje,
  pesoTexto,
  posicionSinCompras,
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
  | { vez: number; tipo: "compra"; carteraId: string; compraId: string; fase: "colapsando" | "oculto" | "enviando" };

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

function DetalleCartera({
  cartera, detalle, serie, periodo, modoPos, nombres, estrategiaEnlazada, movil, horaConsulta,
  detalleError = false, onReintentar,
  onVolver, onPeriodo, onModo, onComparar, onAbrirPosicion, onAddPosicion, onOpciones,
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
  onVolver: () => void;
  onPeriodo: (periodo: PeriodoSerie) => void;
  onModo: (modo: "diario" | "total") => void;
  onComparar: () => void;
  onAbrirPosicion: (ticker: string) => void;
  onAddPosicion: () => void;
  onOpciones: () => void;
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
    ? diferenciaSerie(serie, Boolean(cartera.estrategia_id) && fin.e !== null)
    : (periodo === "total" ? parsearPct(cartera.dif) : null);
  const etiquetaEstrategia = estrategiaEnlazada?.nombre ?? (cartera.estrategia_id ? t("seguimiento_estrategia") : null);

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
            <h2>{t("seguimiento_primera_posicion_t")}</h2>
          </div>
          <button type="button" className="mi-boton-pri" onClick={onAddPosicion}>
            {t("seguimiento_anadir_posicion")}
          </button>
        </>
      ) : (
        <>
          <div className="mi-cf">
            {dif !== null ? (
              <>
                <span className="mi-cifra num">{signo(dif, 1, locale)}</span>
                <span className="mi-cf-texto">
                  {t(dif < 0 ? "seguimiento_puntos_bajo" : "seguimiento_puntos_sobre", { ref: nombreRef })}
                </span>
              </>
            ) : <span className="mi-cf-vacio" />}
            <div className="sg-periodo" role="group" aria-label={t("seguimiento_periodo_grupo")}>
              <button
                type="button"
                aria-pressed={periodo === "total"}
                onClick={() => onPeriodo("total")}
              >
                {t("seguimiento_total")}
              </button>
              <button
                type="button"
                aria-pressed={periodo === "semana"}
                onClick={() => onPeriodo("semana")}
              >
                {t("seguimiento_semana")}
              </button>
            </div>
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
            {posiciones.map((p, i) => {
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

          <button type="button" className="mi-boton-pri" onClick={onAddPosicion}>
            {t("seguimiento_anadir_posicion")}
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
  cartera, posicion, nombre, colapsandoCompraId, onVolver, onEditarCompra, onAddCompra,
}: {
  cartera: CarteraResumen;
  posicion: Posicion;
  nombre: string;
  colapsandoCompraId: string | null;
  onVolver: () => void;
  onEditarCompra: (compra: Compra) => void;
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
        ) : <span className="mi-cf-vacio" />}
        <span className="mi-cf-texto num">{resultadoUsd}</span>
      </div>

      <p className="cu-cab">{t("seguimiento_tu_posicion")}</p>
      <ul className="cu-grupo">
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
        {parsearPct(posicion.peso) !== null && (
          <li>
            <div className="cu-celda dato">
              <span>{t("seguimiento_peso_label")}</span>
              <span className="valor fuerte num">{pesoTexto(parsearPct(posicion.peso)!, locale)}</span>
            </div>
          </li>
        )}
      </ul>

      <p className="cu-cab">{t("seguimiento_compras")}</p>
      <ul className="cu-grupo">
        {posicion.compras.map((c) => (
          <FilaColapsable key={c.id} colapsa={colapsandoCompraId === c.id}>
            <button type="button" className="cu-celda alta sg-compra" data-repone={c.id}
              disabled={colapsandoCompraId === c.id} onClick={() => onEditarCompra(c)}>
              <span className="t">
                <b>{t("seguimiento_acciones", { acciones: Number(c.acciones), texto: accionesTexto(c.acciones, locale) })}</b>
                <small>{fechaCorta(c.fecha, locale)}</small>
              </span>
              <span className="valor fuerte num">{dolares(Number(c.precio), locale)}</span>
            </button>
          </FilaColapsable>
        ))}
      </ul>
      <button type="button" className="mi-boton-pri" onClick={onAddCompra}>
        {t("seguimiento_anadir_compra")}
      </button>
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
    () => getDetalleCartera(carteraId as string),
    120_000,
  );
  // En total la serie ya viene en el detalle: solo se pide la de semana.
  const serieHook = useCache<SerieCartera | string>(
    carteraId && periodo === "semana" ? `seguimiento:serie:${carteraId}:semana` : null,
    () => getSerieCartera(carteraId as string, "semana"),
    120_000,
  );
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
      ?? (serieHook.cargando && ultimaSerie?.clave === `${carteraId}:semana`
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
    detalleHook.refrescar();
    serieHook.refrescar();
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
      invalidar("seguimiento:resumen");
      if (vivoRef.current) avisar(t("seguimiento_empresa_quitada"));
    } else {
      invalidar(
        `seguimiento:cartera:${p.carteraId}`,
        `seguimiento:serie:${p.carteraId}:total`,
        `seguimiento:serie:${p.carteraId}:semana`,
        "seguimiento:resumen",
      );
      if (vivoRef.current) avisar(t("seguimiento_compra_eliminada"));
    }
  };

  const enviarPendiente = async (p: BorradoPendiente) => {
    if (!marcarEnviando(p)) return;
    let error: string | null = null;
    try {
      const r = p.tipo === "empresa"
        ? await quitarItem(p.listaId, p.ticker)
        : await borrarCompra(p.carteraId, p.compraId);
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
      : borrarCompraKeepalive(p.carteraId, p.compraId, token));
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
    | { tipo: "compra"; carteraId: string; compraId: string },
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

  const seleccionar = (tipo: "cartera" | "lista", id: string) => {
    const p = pendienteRef.current;
    if (p) void enviarPendienteKeepalive(p);
    const siguiente: Seleccion = { tipo, id };
    setSeleccion(siguiente);
    onSeleccionCambio?.(siguiente);
    setPosicionTicker(null);
    setPeriodo("total");
    setModoPos("diario");
  };

  const volverLista = () => {
    const p = pendienteRef.current;
    if (p) void enviarPendienteKeepalive(p);
    setSeleccion(null);
    onSeleccionCambio?.(null);
    setPosicionTicker(null);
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
      `seguimiento:serie:${cartera.id}:total`,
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

  const eliminarCompra = (compra: Compra) => {
    if (!carteraId) return;
    setHojaEditarCompra(null);
    void empezarBorrado({ tipo: "compra", carteraId, compraId: compra.id });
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
      `seguimiento:serie:${nuevoId}:total`,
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
    ? posicionSinCompras(posicionSel, comprasOcultas)
    : posicionSel;
  const avisoDeshacer = pendiente && pendiente.fase !== "enviando" ? (
    <AvisoDeshacer
      texto={pendiente.tipo === "empresa" ? t("seguimiento_empresa_quitada") : t("seguimiento_compra_quitada")}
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
              refrescarTodo();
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
        <HojaAddPosicion
          abierta
          onCerrar={() => setHojaAddPosicion(false)}
          carteraId={carteraActiva.id}
          onAnadida={refrescarCartera}
          onAvisar={avisar}
        />
      )}
      {hojaAddCompra && carteraActiva && posicionTicker && (
        <HojaCompra
          abierta
          onCerrar={() => setHojaAddCompra(false)}
          carteraId={carteraActiva.id}
          ticker={posicionTicker}
          nombre={nombrePosicionSel}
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
          onEliminar={() => eliminarCompra(hojaEditarCompra)}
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
      if (posicionTicker && posicionVisible) {
        return (
          <DetallePosicion
            cartera={carteraActiva}
            posicion={posicionVisible}
            nombre={nombrePosicionSel}
            colapsandoCompraId={pendiente?.tipo === "compra" && pendiente.fase === "colapsando"
              && pendiente.carteraId === carteraActiva.id ? pendiente.compraId : null}
            onVolver={() => setPosicionTicker(null)}
            onEditarCompra={(compra) => setHojaEditarCompra(compra)}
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
          onVolver={volverLista}
          onPeriodo={(p) => setPeriodo(p)}
          onModo={setModoPos}
          onComparar={() => setHojaComparar(true)}
          onAbrirPosicion={setPosicionTicker}
          onAddPosicion={() => setHojaAddPosicion(true)}
          onOpciones={() => setHojaCartera(true)}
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
