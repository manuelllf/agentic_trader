"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useConfirmar } from "@/components/Confirmar";
import { normalizeLocale } from "@/i18n/locale";
import { porcentaje, signo } from "@vennett/liga-dominio";
import type { Estrategia } from "@/lib/liga/api";
import { useCache } from "@/lib/liga/cache";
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
import {
  borrarCartera,
  borrarCompra,
  borrarLista,
  getDetalleCartera,
  getResumenSeguimiento,
  getSerieCartera,
  quitarItem,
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
  puntoFinalSerie,
  precioActual,
  resultadoPosicion,
} from "./seguimientoModelo";
import "../ficha/[id]/ficha.css";

type Seleccion = { tipo: "cartera" | "lista"; id: string };
type PrecioLista = { precio: number | null; hoy: number | null };

function esResumen(valor: unknown): valor is SeguimientoResumen {
  return typeof valor === "object" && valor !== null && "carteras" in valor && "listas" in valor;
}

function esDetalle(valor: unknown): valor is CarteraDetalle {
  return typeof valor === "object" && valor !== null && "posiciones" in valor && "nombre" in valor;
}

function esSerie(valor: unknown): valor is SerieCartera {
  return typeof valor === "object" && valor !== null && "c" in valor && "s" in valor;
}

function DetallePreciosOculto({
  id, onDatos,
}: { id: string; onDatos: (posiciones: readonly Posicion[]) => void }) {
  const { datos } = useCache<CarteraDetalle | string>(
    `seguimiento:cartera:${id}`,
    () => getDetalleCartera(id),
    120_000,
  );
  useEffect(() => {
    if (esDetalle(datos)) onDatos(datos.posiciones);
  }, [datos, onDatos]);
  return null;
}

function ListaSeguimiento({
  carteras, listas, horaConsulta, onAbrir,
}: {
  carteras: readonly CarteraResumen[];
  listas: readonly ListaResumen[];
  horaConsulta: string;
  onAbrir: (tipo: "cartera" | "lista", id: string) => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  if (carteras.length === 0 && listas.length === 0) {
    return (
      <div className="sg-hueco">
        <h2>{t("seguimiento_vacia_t")}</h2>
        <p>{t("seguimiento_vacia_d")}</p>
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
      <p className="sg-pie">{t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}</p>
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
      <p className="mi-maestro-pie">{t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}</p>
    </section>
  );
}

function DetalleCartera({
  cartera, detalle, serie, periodo, modoPos, nombres, estrategiaEnlazada, movil, horaConsulta,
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
  onVolver: () => void;
  onPeriodo: () => void;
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
  const nombreRef = estrategiaEnlazada?.nombre
    ?? (cartera.estrategia_id ? t("seguimiento_estrategia") : t("seguimiento_sp500"));
  const dif = serie
    ? diferenciaSerie(serie, Boolean(cartera.estrategia_id))
    : (periodo === "total" ? parsearPct(cartera.dif) : null);
  const fin = puntoFinalSerie(serie);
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

      {vacia ? (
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
            <button
              type="button"
              className="mi-periodo"
              onClick={onPeriodo}
              aria-label={t("seguimiento_cambiar_periodo_aria")}
            >
              {t(periodo === "total" ? "seguimiento_total" : "seguimiento_semana")}
            </button>
          </div>

          {serie ? (
            <CurvaSeguimiento
              key={`${cartera.id}-${periodo}`}
              serie={serie}
              etiquetaEstrategia={etiquetaEstrategia}
              className={movil ? undefined : "desk"}
            />
          ) : (
            <div className="mi-curva vacia">
              <p className="mi-curva-vacia">{t("seguimiento_cargando")}</p>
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
              { valor: "total", etiqueta: t("seguimiento_total") },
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
              return (
                <li key={p.ticker}>
                  <button
                    type="button"
                    className={`fi-emp-fila${i > 0 ? " sep" : ""}`}
                    onClick={() => onAbrirPosicion(p.ticker)}
                  >
                    <span className="fi-emp-izq">
                      <b>{nombre}</b>
                      <small>
                        {t("seguimiento_acciones_valor", {
                          acciones: accionesTexto(p.acciones, locale),
                          valor: p.valor != null ? dolares(Number(p.valor), locale) : "-",
                        })}
                      </small>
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
          <p className="sg-pie">
            {t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}
            {" "}
            {t("seguimiento_pie_dividendos")}
          </p>
        </>
      )}
    </div>
  );
}

function DetallePosicion({
  cartera, posicion, nombre, onVolver, onEditarCompra, onAddCompra,
}: {
  cartera: CarteraResumen;
  posicion: Posicion;
  nombre: string;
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
      </ul>

      <p className="cu-cab">{t("seguimiento_compras")}</p>
      <ul className="cu-grupo">
        {posicion.compras.map((c) => (
          <li key={c.id}>
            <button type="button" className="cu-celda alta sg-compra" onClick={() => onEditarCompra(c)}>
              <span className="t">
                <b>{t("seguimiento_acciones", { acciones: accionesTexto(c.acciones, locale) })}</b>
                <small>{fechaCorta(c.fecha, locale)}</small>
              </span>
              <span className="valor fuerte num">{dolares(Number(c.precio), locale)}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="mi-boton-pri" onClick={onAddCompra}>
        {t("seguimiento_anadir_compra")}
      </button>
    </div>
  );
}

function DetalleLista({
  lista, nombres, precios, movil, horaConsulta, onVolver, onAnadir, onQuitar, onOpciones,
}: {
  lista: ListaResumen;
  nombres: Record<string, string>;
  precios: Record<string, PrecioLista>;
  movil: boolean;
  horaConsulta: string;
  onVolver: () => void;
  onAnadir: () => void;
  onQuitar: (ticker: string) => void;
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
            <li key={ticker}>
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
                  className="sg-quita"
                  aria-label={t("seguimiento_quitar_empresa", { nombre })}
                  onClick={() => onQuitar(ticker)}
                >
                  <IconoSeguimiento glifo="borrar" tamano={18} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <button type="button" className="mi-boton-pri" onClick={onAnadir}>
        {t("seguimiento_anadir_empresa")}
      </button>
      <p className="sg-pie">{t("seguimiento_pie_vivo_hora", { hora: horaConsulta })}</p>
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
};

export function VistaSeguimiento({
  escritorio, estrategias, avisar, abrirNuevo, onCerrarNuevo, selectorVista,
}: VistaSeguimientoProps) {
  const t = useTranslations();
  const { confirmar, dialogo } = useConfirmar();

  const resumenHook = useCache<SeguimientoResumen | string>(
    "seguimiento:resumen", getResumenSeguimiento, 120_000,
  );
  const resumen = esResumen(resumenHook.datos) ? resumenHook.datos : null;
  const carteras = resumen?.carteras ?? [];
  const listas = resumen?.listas ?? [];

  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const [posicionTicker, setPosicionTicker] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<PeriodoSerie>("total");
  const [modoPos, setModoPos] = useState<"diario" | "total">("diario");
  const [precios, setPrecios] = useState<Record<string, PrecioLista>>({});
  const [hojaCrear, setHojaCrear] = useState<"cartera" | "lista" | "importar" | null>(null);
  const [hojaCartera, setHojaCartera] = useState(false);
  const [hojaLista, setHojaLista] = useState(false);
  const [hojaComparar, setHojaComparar] = useState(false);
  const [hojaAddPosicion, setHojaAddPosicion] = useState(false);
  const [hojaAddCompra, setHojaAddCompra] = useState(false);
  const [hojaAddEmpresa, setHojaAddEmpresa] = useState(false);
  const [hojaEditarCompra, setHojaEditarCompra] = useState<Compra | null>(null);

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
  const serieHook = useCache<SerieCartera | string>(
    carteraId ? `seguimiento:serie:${carteraId}:${periodo}` : null,
    () => getSerieCartera(carteraId as string, periodo),
    120_000,
  );
  const detalle = esDetalle(detalleHook.datos) ? detalleHook.datos : null;
  const serie = esSerie(serieHook.datos) ? serieHook.datos : null;

  const guardarPrecios = useCallback((posiciones: readonly Posicion[]) => {
    setPrecios((prev) => {
      let cambio = false;
      const siguiente = { ...prev };
      for (const p of posiciones) {
        const clave = p.ticker.toUpperCase();
        const dato = { precio: precioActual(p), hoy: parsearPct(p.hoy_pct) };
        const actual = siguiente[clave];
        if (!actual || actual.precio !== dato.precio || actual.hoy !== dato.hoy) {
          siguiente[clave] = dato;
          cambio = true;
        }
      }
      return cambio ? siguiente : prev;
    });
  }, []);

  const tickersNombres: string[] = [];
  if (detalle) for (const p of detalle.posiciones) tickersNombres.push(p.ticker);
  if (listaActiva) tickersNombres.push(...listaActiva.items);
  if (posicionTicker) tickersNombres.push(posicionTicker);
  const nombres = useNombresEmpresas(tickersNombres);

  const estrategiaEnlazada = carteraActiva?.estrategia_id
    ? estrategias.find((e) => e.id === carteraActiva.estrategia_id) ?? null
    : null;
  const horaConsulta = carteraActiva
    ? (detalle?.hora_consulta ?? resumen?.hora_consulta ?? "")
    : (resumen?.hora_consulta ?? "");

  const seleccionar = (tipo: "cartera" | "lista", id: string) => {
    setSeleccion({ tipo, id });
    setPosicionTicker(null);
    setPeriodo("total");
    setModoPos("diario");
  };

  const volverLista = () => {
    setSeleccion(null);
    setPosicionTicker(null);
    setPeriodo("total");
  };

  const refrescarCartera = () => {
    detalleHook.refrescar();
    serieHook.refrescar();
    resumenHook.refrescar();
  };

  const refrescarTodo = () => {
    resumenHook.refrescar();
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
    setPosicionTicker(null);
    refrescarTodo();
  };

  const eliminarCompra = async (compra: Compra) => {
    if (!carteraId) return;
    const ok = await confirmar({
      titulo: t("seguimiento_eliminar_compra_t"),
      texto: t("seguimiento_eliminar_compra_d"),
      aceptar: t("seguimiento_eliminar_compra"),
      peligro: true,
    });
    if (!ok) return;
    const r = await borrarCompra(carteraId, compra.id);
    if (typeof r === "string") {
      avisar(r, true);
      return;
    }
    avisar(t("seguimiento_compra_eliminada"));
    setHojaEditarCompra(null);
    refrescarCartera();
  };

  const quitarEmpresa = async (ticker: string) => {
    if (!listaActiva) return;
    const nombre = nombres[ticker] ?? ticker;
    const ok = await confirmar({
      titulo: t("seguimiento_quitar_empresa_t", { nombre }),
      texto: t("seguimiento_quitar_empresa_d"),
      aceptar: t("seguimiento_quitar"),
      peligro: true,
    });
    if (!ok) return;
    const r = await quitarItem(listaActiva.id, ticker);
    if (typeof r === "string") {
      avisar(r, true);
      return;
    }
    avisar(t("seguimiento_empresa_quitada"));
    refrescarTodo();
  };

  const importada = (nuevoId: string) => {
    refrescarTodo();
    seleccionar("cartera", nuevoId);
  };

  const posicionSel = posicionTicker && detalle
    ? detalle.posiciones.find((p) => p.ticker === posicionTicker) ?? null
    : null;
  const nombrePosicionSel = posicionTicker
    ? (nombres[posicionTicker] ?? posicionTicker)
    : "";

  const hojas = (
    <>
      {abrirNuevo && (
        <HojaCrear abierta onCerrar={onCerrarNuevo} onElegir={setHojaCrear} />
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
          onImportada={importada}
          onAvisar={avisar}
        />
      )}
    </>
  );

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
      </div>
    ) : esqueleto;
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
      </div>
    ) : error;
  }

  const detalleActivo = (() => {
    if (activa?.tipo === "lista" && listaActiva) {
      return (
        <DetalleLista
          lista={listaActiva}
          nombres={nombres}
          precios={precios}
          movil={!escritorio}
          horaConsulta={horaConsulta}
          onVolver={volverLista}
          onAnadir={() => setHojaAddEmpresa(true)}
          onQuitar={(ticker) => void quitarEmpresa(ticker)}
          onOpciones={() => setHojaLista(true)}
        />
      );
    }
    if (carteraActiva) {
      if (posicionTicker && posicionSel) {
        return (
          <DetallePosicion
            cartera={carteraActiva}
            posicion={posicionSel}
            nombre={nombrePosicionSel}
            onVolver={() => setPosicionTicker(null)}
            onEditarCompra={(compra) => setHojaEditarCompra(compra)}
            onAddCompra={() => setHojaAddCompra(true)}
          />
        );
      }
      return (
        <DetalleCartera
          cartera={carteraActiva}
          detalle={detalle}
          serie={serie}
          periodo={periodo}
          modoPos={modoPos}
          nombres={nombres}
          estrategiaEnlazada={estrategiaEnlazada}
          movil={!escritorio}
          horaConsulta={horaConsulta}
          onVolver={volverLista}
          onPeriodo={() => setPeriodo((p) => (p === "total" ? "semana" : "total"))}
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
        {listaActiva && carteras.length > 0 && (
          <div hidden>
            {carteras.map((c) => (
              <DetallePreciosOculto key={c.id} id={c.id} onDatos={guardarPrecios} />
            ))}
          </div>
        )}
        {hojas}
        {dialogo}
      </>
    );
  }

  return (
    <>
      <div className="lv-principal sg-movil">
        {activa ? detalleActivo : (
          <ListaSeguimiento
            carteras={carteras}
            listas={listas}
            horaConsulta={resumen.hora_consulta}
            onAbrir={seleccionar}
          />
        )}
      </div>
      {listaActiva && carteras.length > 0 && (
        <div hidden>
          {carteras.map((c) => (
            <DetallePreciosOculto key={c.id} id={c.id} onDatos={guardarPrecios} />
          ))}
        </div>
      )}
      {hojas}
      {dialogo}
    </>
  );
}
