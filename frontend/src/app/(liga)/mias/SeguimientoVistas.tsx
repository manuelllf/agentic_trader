"use client";

import { useState, useEffect, useRef, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { Estrategia } from "@/lib/liga/api";
import { CabeceraApp } from "../_ui/CabeceraApp";
import { ErrorLiga } from "../_ui/ErrorLiga";
import { claseRetorno } from "../_ui/claseRetorno";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { SelectorPeriodos } from "../_ui/GraficaRendimiento";
import { CurvaSeguimiento, type PuntoActivoCurva } from "./CurvaMias";
import { IconoMas, IconoSeguimiento } from "./IconosSeguimiento";
import { Cifra } from "./PaginaMias";
import type {
  CarteraDetalle,
  CarteraResumen,
  Coincidencias,
  Compra,
  ListaResumen,
  Posicion,
  SerieCartera,
} from "./seguimientoApi";
import { precargarEmpresaSeguimiento } from "./seguimientoApi";
import type { Periodo } from "@/lib/liga/grafica";
import {
  accionesTexto,
  cifraPorcentajeSeguimiento,
  costePosicion,
  dolares,
  dolaresConSigno,
  fechaCorta,
  parsearPct,
  porcentajeSeguimiento as porcentaje,
  pesoTexto,
  puntoFinalSerie,
  precioActual,
  resultadoPosicion,
} from "./seguimientoModelo";

export type Seleccion = { tipo: "cartera" | "lista"; id: string };
export type PrecioLista = { precio: number | null; hoy: number | null };
export type CoinResumen = {
  compartidas: number;
  soloTuya: number;
  soloEstrategia: number;
};

function movimientoReducido(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Fila que se colapsa midiendo su altura: sin ese número inicial no hay transición que ver. */
function FilaColapsable({ colapsa, children }: { colapsa: boolean; children: ReactNode }) {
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
    <li ref={ref} className={colapsa ? "sg-fila-colapsando" : undefined}>
      {children}
    </li>
  );
}

function Chevron() {
  return <span className="sg-chev"><IconoSeguimiento glifo="chev" tamano={16} grosor={2} /></span>;
}

/** Cabecera de las páginas empujadas: usa CabeceraApp en móvil y conserva sg-barra en escritorio. */
function Barra({ titulo, movil, onVolver, acciones }: {
  titulo: string; movil: boolean; onVolver?: () => void; acciones?: ReactNode;
}) {
  const t = useTranslations();
  if (movil) {
    return (
      <CabeceraApp
        sinCampana
        titulo={titulo}
        volver={onVolver ? { etiqueta: t("seguimiento_volver"), texto: t("seguimiento_volver"), onClick: onVolver, className: "sg-volver" } : undefined}
        derecha={acciones}
      />
    );
  }
  return (
    <header className={`sg-barra${onVolver ? "" : " sin-volver"}`}>
      {onVolver && (
        <button type="button" className="sg-volver" onClick={onVolver}>
          <IconoSeguimiento glifo="atras" tamano={20} grosor={2} />
          <span className="sr-only">{t("seguimiento_volver")}</span>
        </button>
      )}
      <h2>{titulo}</h2>
      {acciones && <div className="sg-barra-acc">{acciones}</div>}
    </header>
  );
}

function BotonBarra({ etiqueta, glifo, onClick }: {
  etiqueta: string; glifo: "mas"; onClick: () => void;
}) {
  return (
    <button type="button" className="sg-barra-btn" onClick={onClick}>
      <IconoSeguimiento glifo={glifo} tamano={22} grosor={2} />
      <span className="sr-only">{etiqueta}</span>
    </button>
  );
}

function BotonOpciones({ onClick }: { onClick: () => void }) {
  const t = useTranslations();
  return (
    <button type="button" className="sg-more" aria-label={t("seguimiento_opciones")} onClick={onClick}>
      <IconoMas />
    </button>
  );
}

function HoraConsulta({ hora }: { hora: string }) {
  const t = useTranslations();
  return hora ? <p className="sg-pie sg-hora">{t("seguimiento_cotizaciones_hora", { hora })}</p> : null;
}

export function ListaSeguimiento({
  carteras, listas, horaConsulta, activa = null, onAbrir, onCrear, onImportar,
}: {
  carteras: readonly CarteraResumen[];
  listas: readonly ListaResumen[];
  estrategias?: readonly Estrategia[];
  horaConsulta: string;
  activa?: Seleccion | null;
  onAbrir: (tipo: "cartera" | "lista", id: string) => void;
  onCrear: () => void;
  onImportar: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  if (carteras.length === 0 && listas.length === 0) {
    return (
      <div className="mi-vacio-app">
        <h2>{t("seguimiento_vacia_t")}</h2>
        <div className="mi-acciones">
          <button type="button" className="mi-boton-pri" onClick={onCrear}>
            {t("seguimiento_vacia_boton")}
          </button>
          <button type="button" className="mi-boton-neu" onClick={onImportar}>
            {t("seguimiento_importar_titulo")}
          </button>
        </div>
      </div>
    );
  }
  const elegida = (tipo: Seleccion["tipo"], id: string) => activa?.tipo === tipo && activa.id === id;
  return (
    <>
      <section className="mi-card sg-tarjeta" aria-label={t("seguimiento_lista_aria")}>
        <ul className="lv-lista sg-lista">
          {carteras.map((c) => {
            const dia = parsearPct(c.dia_pct);
            const diaUsd = parsearPct(c.dia_usd);
            const tonoDia = claseRetorno(dia, 1);
            const tonoDiaUsd = diaUsd !== null ? claseRetorno(diaUsd, 2) : "";
            const sel = elegida("cartera", c.id);
            return (
              <li key={`cartera-${c.id}`} className="lv-fila">
                <button type="button" className={`lv-fila-abre sg-fila${sel ? " activa" : ""}`}
                  aria-current={sel ? "true" : undefined} onClick={() => onAbrir("cartera", c.id)}>
                  <span className="sg-fila-ico" aria-hidden="true">
                    <IconoSeguimiento glifo="carpeta" tamano={20} grosor={1.8} />
                  </span>
                  <span className="sg-fila-txt">
                    <b>{c.nombre}</b>
                    <small className="num">{dolares(Number(c.valor), locale)}</small>
                  </span>
                  <span className="sg-fila-der">
                    <span className={`sg-fila-cif sg-fila-dia-pct num${tonoDia ? ` ${tonoDia}` : ""}`}>
                      {dia !== null ? porcentaje(dia, 1, locale) : "-"}
                    </span>
                    {diaUsd !== null && (
                      <small className={`sg-fila-usd num${tonoDiaUsd ? ` ${tonoDiaUsd}` : ""}`}>
                        {dolaresConSigno(diaUsd, locale)}
                      </small>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
          {listas.map((l) => {
            const sel = elegida("lista", l.id);
            return (
              <li key={`lista-${l.id}`} className="lv-fila">
                <button type="button" className={`lv-fila-abre sg-fila${sel ? " activa" : ""}`}
                  aria-current={sel ? "true" : undefined} onClick={() => onAbrir("lista", l.id)}>
                  <span className="sg-fila-ico" aria-hidden="true">
                    <IconoSeguimiento glifo="listaLineas" tamano={20} grosor={1.8} />
                  </span>
                  <span className="sg-fila-txt">
                    <b>{l.nombre}</b>
                  </span>
                  <Chevron />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <button type="button" className="mi-boton-neu sg-nueva" onClick={onCrear}>
        {t("seguimiento_nueva")}
      </button>
      <HoraConsulta hora={horaConsulta} />
    </>
  );
}

export function DetalleCartera({
  cartera, detalle, serie, serieActual = serie, serieCargando = false, serieError = null,
  periodo, modoPos, nombres, estrategiaEnlazada, movil, horaConsulta,
  detalleError = null, onReintentar, onReintentarSerie, coinResumen = null,
  onVolver, onPeriodo, onModo, onComparar, onAbrirPosicion, onAddPosicion, onOpciones,
  onImportar, onVerCoincidencias,
}: {
  cartera: CarteraResumen;
  detalle: CarteraDetalle | null;
  serie: SerieCartera | null;
  serieActual?: SerieCartera | null;
  serieCargando?: boolean;
  serieError?: string | null;
  periodo: Periodo;
  modoPos: "diario" | "total";
  nombres: Record<string, string>;
  estrategiaEnlazada: Estrategia | null;
  movil: boolean;
  horaConsulta: string;
  /** Mensaje del fallo al cargar el detalle; `null` si no lo hay. */
  detalleError?: string | null;
  onReintentar: () => void;
  onReintentarSerie?: () => void;
  coinResumen?: CoinResumen | null;
  onVolver: () => void;
  onPeriodo: (periodo: Periodo) => void;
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
  const [puntoActivo, setPuntoActivo] = useState<PuntoActivoCurva>(null);
  const posiciones = detalle?.posiciones ?? [];
  const vacia = detalle ? posiciones.length === 0 : cartera.empresas === 0;
  const fin = puntoFinalSerie(serieActual);
  const sinSerieEstrategia = periodo !== "dia" && Boolean(cartera.estrategia_id) && serieActual !== null
    && serieActual.c.length > 0 && fin.e === null;
  const valorCartera = Number(detalle ? detalle.valor : cartera.valor);
  const diaPct = parsearPct(detalle ? detalle.dia_pct : cartera.dia_pct);
  const diaUsdCartera = parsearPct(detalle ? detalle.dia_usd : cartera.dia_usd);
  const gananciaUsd = periodo === "dia"
    ? (parsearPct(serieActual?.ganancia) ?? diaUsdCartera)
    : parsearPct(serieActual?.ganancia);
  const tonoGanancia = gananciaUsd !== null ? claseRetorno(gananciaUsd, 2) : "";
  const cifraPeriodo = puntoActivo !== null
    ? puntoActivo.c
    : (periodo === "dia" ? diaPct : fin.c);
  const etiquetaEstrategia = estrategiaEnlazada?.nombre ?? (cartera.estrategia_id ? t("seguimiento_estrategia") : null);
  const tonoEst = claseRetorno(fin.e, 1);
  const tonoSp = claseRetorno(fin.s, 1);
  const abiertas = posiciones
    .filter((p) => !p.cerrada)
    .slice()
    .sort((a, b) => Number(b.valor ?? 0) - Number(a.valor ?? 0));
  const cerradas = posiciones.filter((p) => p.cerrada);
  const realizadoTotal = posiciones.reduce((acc, p) => acc + (Number(p.realizado) || 0), 0);
  const dividendosTotal = posiciones.reduce((acc, p) => acc + (Number(p.dividendos) || 0), 0);
  const primerIndiceE = serieActual?.e
    ? serieActual.e.findIndex((v) => parsearPct(v) !== null)
    : -1;
  // Solo cuando la estrategia empieza más tarde: sin ello la diferencia no cuadra con la comparación.
  const pieCurva = periodo !== "dia" && primerIndiceE > 0 && serieActual?.d?.[primerIndiceE]
    ? t("seguimiento_empezo_tarde", {
      estrategia: estrategiaEnlazada?.nombre ?? t("seguimiento_estrategia"),
      fechaEstrategia: fechaCorta(serieActual.d[primerIndiceE]!, locale),
    })
    : null;
  const conError = detalleError !== null && !detalle;
  const nombreFila = (ticker: string) => {
    const nombre = nombres[ticker];
    return nombre && nombre !== ticker ? `${ticker} · ${nombre}` : ticker;
  };

  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: cartera.nombre })}>
      <Barra
        titulo={cartera.nombre}
        movil={movil}
        onVolver={movil ? onVolver : undefined}
        acciones={(
          <>
            {!movil && !vacia && !conError && (
              <>
                <button type="button" className="mi-dbtn pri" onClick={onAddPosicion}>
                  {t("seguimiento_registrar_operacion")}
                </button>
                <button type="button" className="mi-dbtn" onClick={onImportar}>
                  {t("seguimiento_importar_accion")}
                </button>
              </>
            )}
            <BotonOpciones onClick={onOpciones} />
          </>
        )}
      />

      {conError ? (
        <ErrorLiga
          titulo={t("seguimiento_error_cargar")}
          mensaje={detalleError}
          accion={{ texto: t("seguimiento_reintentar"), onClick: onReintentar }}
        />
      ) : vacia ? (
        <div className="mi-vacio-app">
          <h2>{t("seguimiento_primera_operacion_t")}</h2>
          <div className="mi-acciones">
            <button type="button" className="mi-boton-pri" onClick={onAddPosicion}>
              {t("seguimiento_registrar_operacion")}
            </button>
            <button type="button" className="mi-boton-neu" onClick={onImportar}>
              {t("seguimiento_importar_fichero")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className={`sg-heroe ${claseRetorno(cifraPeriodo, 1)}`.trim()}>
            <div className="sg-heroe-izq">
              <p className="sg-heroe-etq">{t("seguimiento_heroe_rentabilidad")}</p>
              {cifraPeriodo !== null
                ? <Cifra texto={cifraPorcentajeSeguimiento(cifraPeriodo, 1, locale)} unidad="%" />
                : <Cifra texto="-" />}
            </div>
            <div className="sg-heroe-der">
              <p className="sg-heroe-valor num">{dolares(valorCartera, locale)}</p>
              {gananciaUsd !== null && (
                <p
                  className={`sg-heroe-ganancia num${tonoGanancia ? ` ${tonoGanancia}` : ""}${puntoActivo !== null ? " oculta" : ""}`}
                  aria-hidden={puntoActivo !== null ? "true" : undefined}
                >
                  {dolaresConSigno(gananciaUsd, locale)}
                </p>
              )}
            </div>
          </div>

          <div className="mi-graf">
            {serieError ? (
              <div className="sg-graf-error" role="alert">
                <p>{serieError}</p>
                <button type="button" className="sg-graf-reintentar"
                  onClick={() => (onReintentarSerie ? onReintentarSerie() : onReintentar())}>
                  {t("seguimiento_reintentar")}
                </button>
              </div>
            ) : serie ? (
              <CurvaSeguimiento
                serie={serie}
                etiquetaEstrategia={etiquetaEstrategia}
                conEstrategia={Boolean(cartera.estrategia_id)}
                className={movil ? undefined : "desk"}
                esDia={periodo === "dia" && !serieCargando}
                atenuada={serieCargando}
                onPuntoActivo={setPuntoActivo}
              />
            ) : (
              <div className="mi-curva vacia" role="status" aria-live="polite">
                <span className="sr-only">{t("seguimiento_cargando")}</span>
                <span aria-hidden="true" className="esqueleto-bloque mi-graf-esq" />
              </div>
            )}
          </div>
          <SelectorPeriodos
            valor={periodo}
            onElegir={(p) => { setPuntoActivo(null); onPeriodo(p); }}
            etiquetaGrupo={t("seguimiento_periodo_grupo")}
          />

          <ul className="mi-card sg-comp" aria-label={t("seguimiento_comparar_con")}>
            <li className="sg-comp-item">
              <button type="button" className="sg-comp-fila" onClick={onComparar}>
                <span className={`sg-comp-marca ${cartera.estrategia_id ? "ref" : "vacia"}`} aria-hidden="true" />
                <span className="sg-comp-nom">
                  {etiquetaEstrategia ?? t("seguimiento_comparar_estrategia")}
                </span>
                {cartera.estrategia_id && (
                  <span className={`sg-comp-cif num${tonoEst ? ` ${tonoEst}` : ""}`}>
                    {fin.e !== null ? porcentaje(fin.e, 1, locale) : "-"}
                  </span>
                )}
                <Chevron />
              </button>
            </li>
            <li className="sg-comp-item">
              <div className="sg-comp-fila estatica">
                <span className={`sg-comp-marca ${cartera.estrategia_id ? "indice" : "ref"}`} aria-hidden="true" />
                <span className="sg-comp-nom">{t("seguimiento_sp500")}</span>
                <span className={`sg-comp-cif num${tonoSp ? ` ${tonoSp}` : ""}`}>
                  {fin.s !== null ? porcentaje(fin.s, 1, locale) : "-"}
                </span>
              </div>
            </li>
          </ul>
          {sinSerieEstrategia && (
            <p className="sg-pie sg-pie-curva">{t("seguimiento_estrategia_sin_sesiones")}</p>
          )}
          {(serieActual?.excluidas?.length ?? 0) > 0 && (
            <p className="sg-pie sg-pie-curva">
              {t("seguimiento_sin_cotizaciones_curva", { tickers: serieActual!.excluidas!.join(", ") })}
            </p>
          )}
          {pieCurva && <p className="sg-pie sg-pie-curva">{pieCurva}</p>}

          <section className="mi-card sg-bloque sg-posiciones">
            <div className="sg-pos-cab">
              <h3>{t("seguimiento_posiciones")}</h3>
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
            </div>
            <ul className="fi-lista-plana">
              {abiertas.map((p) => {
                const valorPct = parsearPct(modoPos === "diario" ? (p.dia_pct ?? p.hoy_pct) : p.total_pct);
                const valorUsd = modoPos === "diario" ? parsearPct(p.dia_usd) : resultadoPosicion(p);
                const tono = claseRetorno(valorPct, 1);
                const tonoUsd = valorUsd !== null ? claseRetorno(valorUsd, 2) : "";
                const clase = tono ? ` ${tono}` : " neutro";
                const valorPos = p.valor != null ? dolares(Number(p.valor), locale) : "-";
                return (
                  <li key={p.ticker}>
                    <button type="button" className="fi-emp-fila" onClick={() => onAbrirPosicion(p.ticker)}
                      onPointerEnter={() => precargarEmpresaSeguimiento(p.ticker)}
                      onPointerDown={() => precargarEmpresaSeguimiento(p.ticker)}
                      onFocus={() => precargarEmpresaSeguimiento(p.ticker)}>
                      <span className="fi-emp-izq">
                        <b>{nombreFila(p.ticker)}</b>
                        <small className="num">{valorPos}</small>
                      </span>
                      <span className="sg-fila-der">
                        <span className={`lv-pildora num${clase}`}>
                          {valorPct === null ? "-" : porcentaje(valorPct, 1, locale)}
                        </span>
                        {valorUsd !== null && (
                          <small className={`sg-fila-usd num${tonoUsd ? ` ${tonoUsd}` : ""}`}>
                            {dolaresConSigno(valorUsd, locale)}
                          </small>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {movil && (
              <div className="mi-dos-btn">
                <button type="button" className="mi-boton-pri" onClick={onAddPosicion}>
                  {t("seguimiento_registrar_operacion")}
                </button>
                <button type="button" className="mi-boton-neu" onClick={onImportar}>
                  {t("seguimiento_importar_accion")}
                </button>
              </div>
            )}
          </section>

          <button type="button" className="mi-card sg-coinc-btn"
            onClick={cartera.estrategia_id ? onVerCoincidencias : onComparar}>
            <span className="sg-fila-txt">
              <b>{t("seguimiento_coincidencias")}</b>
              <small>
                {cartera.estrategia_id && coinResumen
                  ? t("seguimiento_coin_frase", {
                    dos: coinResumen.compartidas,
                    tuyas: coinResumen.soloTuya,
                    suyas: coinResumen.soloEstrategia,
                    estrategia: estrategiaEnlazada?.nombre ?? t("seguimiento_estrategia"),
                  })
                  : t("seguimiento_coin_sin_estrategia_sub")}
              </small>
            </span>
            <Chevron />
          </button>

          {(realizadoTotal !== 0 || dividendosTotal > 0 || cerradas.length > 0) && (
            <section className="mi-card sg-bloque">
              <h3>{t("seguimiento_ventas_dividendos_cab")}</h3>
              {(realizadoTotal !== 0 || dividendosTotal > 0) && (
                <ul className="sg-datos">
                  {realizadoTotal !== 0 && (
                    <li>
                      <span>{t("seguimiento_resultado_realizado")}</span>
                      <b className="num">{dolaresConSigno(realizadoTotal, locale)}</b>
                    </li>
                  )}
                  {dividendosTotal > 0 && (
                    <li>
                      <span>{t("seguimiento_dividendos_cobrados")}</span>
                      <b className="num">{dolaresConSigno(dividendosTotal, locale)}</b>
                    </li>
                  )}
                </ul>
              )}
              {cerradas.length > 0 && (
                  <ul className="fi-lista-plana sg-cerradas" aria-label={t("seguimiento_posiciones_cerradas")}>
                    {cerradas.map((p) => {
                      const movs = p.movimientos && p.movimientos.length > 0 ? p.movimientos : p.compras;
                      const ultVenta = [...movs].reverse()
                        .find((m) => (m.tipo ?? "compra") === "venta");
                      const cerradoPct = parsearPct(p.total_pct);
                      const subFila = `${ultVenta
                        ? t("seguimiento_cerrada_el", { fecha: fechaCorta(ultVenta.fecha, locale) })
                        : t("seguimiento_posicion_estado_cerrada")}${cerradoPct !== null ? ` · ${porcentaje(cerradoPct, 1, locale)}` : ""}`;
                      return (
                        <li key={p.ticker}>
                          <button type="button" className="fi-emp-fila" onClick={() => onAbrirPosicion(p.ticker)}
                            onPointerEnter={() => precargarEmpresaSeguimiento(p.ticker)}
                            onPointerDown={() => precargarEmpresaSeguimiento(p.ticker)}
                            onFocus={() => precargarEmpresaSeguimiento(p.ticker)}>
                            <span className="fi-emp-izq">
                              <b>{nombreFila(p.ticker)}</b>
                              <small>{subFila}</small>
                            </span>
                            <span className="sg-fila-cif num">
                              {dolaresConSigno(Number(p.realizado) || 0, locale)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
              )}
            </section>
          )}
          {movil && <HoraConsulta hora={horaConsulta} />}
        </>
      )}
    </div>
  );
}

export function DetallePosicion({
  cartera, posicion, nombre, movil, sinCabecera = false, colapsandoCompraId, onVolver, onEditarMovimiento, onAddCompra,
}: {
  cartera: CarteraResumen;
  posicion: Posicion;
  nombre: string;
  movil: boolean;
  sinCabecera?: boolean;
  colapsandoCompraId: string | null;
  onVolver: () => void;
  onEditarMovimiento: (movimiento: Compra) => void;
  onAddCompra: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const precio = precioActual(posicion);
  const diaPos = parsearPct(posicion.dia_pct ?? posicion.hoy_pct);
  const totalPct = parsearPct(posicion.total_pct);
  const resultado = resultadoPosicion(posicion);
  const coste = costePosicion(posicion);
  const precioTexto = precio !== null ? dolares(precio, locale) : "-";
  const diaTexto = diaPos !== null ? porcentaje(diaPos, 1, locale) : "-";
  const valorTexto = posicion.valor != null ? dolares(Number(posicion.valor), locale) : "-";
  const resultadoUsd = resultado !== null ? dolaresConSigno(resultado, locale) : "-";
  const resultadoPct = totalPct !== null ? porcentaje(totalPct, 1, locale) : "-";
  const tonoResultado = resultado !== null ? claseRetorno(resultado, 2) : claseRetorno(totalPct, 1);
  const claseResultado = tonoResultado ? ` ${tonoResultado}` : "";
  const realizado = Number(posicion.realizado) || 0;
  const dividendos = Number(posicion.dividendos) || 0;
  const peso = parsearPct(posicion.peso);
  const cerrada = Boolean(posicion.cerrada);
  const movimientos = posicion.movimientos && posicion.movimientos.length > 0
    ? posicion.movimientos
    : posicion.compras;
  const fechaMovimiento = (ymd: string) => {
    const ano = ymd.slice(0, 4);
    return ano === String(new Date().getFullYear())
      ? fechaCorta(ymd, locale)
      : `${fechaCorta(ymd, locale)} ${ano}`;
  };

  const cuerpo = (
    <>
      <p className={`${sinCabecera ? "em-pos-sub" : "sg-sub-t"} num`}>
        {diaPos !== null
          ? t("seguimiento_ticker_precio_dia", {
            ticker: posicion.ticker,
            precio: precioTexto,
            dia: diaTexto,
          })
          : `${posicion.ticker} · ${precioTexto}`}
      </p>

      <section className="mi-card sg-bloque" aria-label={cartera.nombre}>
        <h3>{t("seguimiento_tu_posicion")}</h3>
        <ul className="sg-datos">
          {cerrada ? (
            <>
              <li>
                <span>{t("seguimiento_posicion_estado_cerrada")}</span>
                <b className="num">{accionesTexto(posicion.acciones, locale)}</b>
              </li>
              {totalPct !== null && (
                <li>
                  <span>{t("seguimiento_resultado")}</span>
                  <b className={`num${claseResultado}`}>{resultadoPct}</b>
                </li>
              )}
            </>
          ) : (
            <>
              <li>
                <span>{t("seguimiento_acciones_label")}</span>
                <b className="num">{accionesTexto(posicion.acciones, locale)}</b>
              </li>
              <li>
                <span>{t("seguimiento_precio_medio")}</span>
                <b className="num">{dolares(Number(posicion.precio_medio), locale)}</b>
              </li>
              <li>
                <span>{t("seguimiento_coste_total")}</span>
                <b className="num">{dolares(coste, locale)}</b>
              </li>
              <li>
                <span>{t("seguimiento_valor_mercado")}</span>
                <b className="num">{valorTexto}</b>
              </li>
              <li>
                <span>{t("seguimiento_resultado")}</span>
                <b className={`num${claseResultado}`}>
                  {t("seguimiento_resultado_junto", { usd: resultadoUsd, pct: resultadoPct })}
                </b>
              </li>
            </>
          )}
          {realizado !== 0 && (
            <li>
              <span>{t("seguimiento_resultado_realizado")}</span>
              <b className="num">{dolaresConSigno(realizado, locale)}</b>
            </li>
          )}
          {dividendos > 0 && (
            <li>
              <span>{t("seguimiento_dividendos_cobrados")}</span>
              <b className="num">{dolaresConSigno(dividendos, locale)}</b>
            </li>
          )}
          {peso !== null && (
            <li>
              <span>{t("seguimiento_peso_label")}</span>
              <b className="num">{pesoTexto(peso, locale)}</b>
            </li>
          )}
        </ul>
      </section>

      <section className="mi-card sg-bloque">
        <h3>{t("seguimiento_movimientos")}</h3>
        <ul className="sg-movs">
          {[...movimientos].reverse().map((m) => {
            const tipoM = (m.tipo ?? "compra") as "compra" | "venta" | "dividendo";
            const titulo = `${t(tipoM === "dividendo"
              ? "seguimiento_tipo_dividendo"
              : tipoM === "venta" ? "seguimiento_tipo_venta" : "seguimiento_tipo_compra")} · ${fechaMovimiento(m.fecha)}`;
            const operacion = tipoM === "dividendo"
              ? t("seguimiento_dividendo_neto")
              : t("seguimiento_mov_acciones", {
                acciones: t("seguimiento_acciones", {
                  acciones: Number(m.acciones), texto: accionesTexto(m.acciones ?? "", locale),
                }),
                precio: dolares(Number(m.precio ?? 0), locale),
              });
            const sub = tipoM === "venta" && m.realizado != null
              ? `${operacion} · ${t("seguimiento_usd_realizado", { usd: dolaresConSigno(Number(m.realizado), locale) })}`
              : operacion;
            const total = tipoM === "dividendo"
              ? dolaresConSigno(Number(m.importe ?? 0), locale)
              : dolares(Number(m.acciones ?? 0) * Number(m.precio ?? 0), locale);
            return (
              <FilaColapsable key={m.id} colapsa={colapsandoCompraId === m.id}>
                <button type="button" className="sg-compra" data-repone={m.id}
                  disabled={colapsandoCompraId === m.id} onClick={() => onEditarMovimiento(m)}>
                  <span className="sg-fila-txt">
                    <b>{titulo}</b>
                    <small className="num">{sub}</small>
                  </span>
                  <span className="sg-fila-cif num">{total}</span>
                </button>
              </FilaColapsable>
            );
          })}
        </ul>
      </section>
    </>
  );

  if (sinCabecera) {
    return <div className="em-posicion">{cuerpo}</div>;
  }
  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: nombre || posicion.ticker })}>
      <Barra
        titulo={nombre || posicion.ticker}
        movil={movil}
        onVolver={onVolver}
        acciones={(
          <BotonBarra etiqueta={t("seguimiento_registrar_operacion")} glifo="mas" onClick={onAddCompra} />
        )}
      />
      {cuerpo}
    </div>
  );
}

export function DetalleCoincidencias({
  datos, cargando, fallo, movil, horaConsulta, nombres, estrategiaEnlazada,
  onVolver, onComparar, onReintentar, onAbrirPosicion,
}: {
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
  const barra = <Barra titulo={t("seguimiento_coincidencias")} movil={movil} onVolver={onVolver} />;
  if (cargando && !datos) {
    return (
      <div className="sg-pag">
        {barra}
        <div className="mi-card sg-bloque" role="status" aria-live="polite">
          <span className="sr-only">{t("seguimiento_cargando")}</span>
          <span aria-hidden="true" className="esqueleto-bloque sg-esq-linea" />
          <span aria-hidden="true" className="esqueleto-bloque sg-esq-linea" />
          <span aria-hidden="true" className="esqueleto-bloque sg-esq-linea corta" />
        </div>
      </div>
    );
  }
  if (fallo || !datos) {
    return (
      <div className="sg-pag">
        {barra}
        <ErrorLiga
          titulo={t("seguimiento_error_cargar")}
          mensaje={fallo && fallo !== t("seguimiento_error_cargar") ? fallo : t("mias_error_texto")}
          accion={{ texto: t("seguimiento_reintentar"), onClick: onReintentar }}
        />
      </div>
    );
  }
  if (!datos.estrategia_id) {
    return (
      <div className="sg-pag">
        {barra}
        <div className="mi-vacio-app">
          <h2>{t("seguimiento_coin_titulo_sin")}</h2>
          <p>{t("seguimiento_coin_sin_d")}</p>
          <div className="mi-acciones">
            <button type="button" className="mi-boton-pri" onClick={onComparar}>
              {t("seguimiento_elegir_estrategia")}
            </button>
          </div>
        </div>
      </div>
    );
  }
  const nombreEstrategia = datos.estrategia_nombre ?? estrategiaEnlazada?.nombre ?? t("seguimiento_estrategia");
  type Fila = Coincidencias["compartidas"][number];
  const sumaPeso = (lista: Fila[]) =>
    lista.reduce((acc, f) => acc + (parsearPct(f.peso_cartera) ?? 0), 0);
  const titulo = (f: Fila) => {
    const nombre = nombres[f.ticker] ?? f.nombre;
    return nombre && nombre !== f.ticker ? `${f.ticker} · ${nombre}` : f.ticker;
  };
  const acciones = (f: Fila) => (f.acciones != null
    ? ` · ${t("seguimiento_acciones", { acciones: Number(f.acciones), texto: accionesTexto(f.acciones, locale) })}`
    : "");
  const filaTuya = (f: Fila, sub: string) => (
    <li key={f.ticker}>
      <button type="button" className="fi-emp-fila" onClick={() => onAbrirPosicion(f.ticker)}
        onPointerEnter={() => precargarEmpresaSeguimiento(f.ticker)}
        onPointerDown={() => precargarEmpresaSeguimiento(f.ticker)}
        onFocus={() => precargarEmpresaSeguimiento(f.ticker)}>
        <span className="fi-emp-izq">
          <b>{titulo(f)}</b>
          <small className="num">{sub}{acciones(f)}</small>
        </span>
      </button>
    </li>
  );
  return (
    <div className="sg-pag">
      {barra}
      <section className="mi-card sg-bloque">
        <h3>
          {t("seguimiento_coin_en_las_dos")}
          {datos.compartidas.length > 0 && (
            <span className="num">{pesoTexto(sumaPeso(datos.compartidas), locale)}</span>
          )}
        </h3>
        {datos.compartidas.length === 0 ? (
          <p className="sg-nada">{t("seguimiento_coin_ninguna")}</p>
        ) : (
          <ul className="fi-lista-plana">
            {datos.compartidas.map((f) => filaTuya(f, t("seguimiento_coin_fila_dos", {
              tuyo: pesoOT(f.peso_cartera), estrategia: pesoOT(f.peso_estrategia),
            })))}
          </ul>
        )}
      </section>

      {datos.solo_tuya.length > 0 && (
        <section className="mi-card sg-bloque">
          <h3>
            {t("seguimiento_coin_solo_tuya_cab")}
            <span className="num">{pesoTexto(sumaPeso(datos.solo_tuya), locale)}</span>
          </h3>
          <ul className="fi-lista-plana">
            {datos.solo_tuya.map((f) => filaTuya(f, t("seguimiento_coin_fila_tuyo", {
              peso: pesoOT(f.peso_cartera),
            })))}
          </ul>
        </section>
      )}

      {datos.solo_estrategia.length > 0 && (
        <section className="mi-card sg-bloque">
          <h3>{t("seguimiento_coin_solo_estrategia_cab", { estrategia: nombreEstrategia })}</h3>
          <ul className="fi-lista-plana">
            {datos.solo_estrategia.map((f) => (
              <li key={f.ticker}>
                <div className="fi-emp-fila">
                  <span className="fi-emp-izq">
                    <b>{titulo(f)}</b>
                    <small className="num">
                      {t("seguimiento_coin_fila_estrategia", { peso: pesoOT(f.peso_estrategia) })}
                      {f.precio != null ? ` · ${dolares(Number(f.precio), locale)}` : ""}
                    </small>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="sg-pie">{t("seguimiento_coin_pie")}</p>
      {movil && <HoraConsulta hora={horaConsulta} />}
    </div>
  );
}

export function DetalleLista({
  lista, nombres, precios, movil, horaConsulta, colapsandoTicker, onVolver, onAnadir, onElegirEmpresa,
  onOpciones,
}: {
  lista: ListaResumen;
  nombres: Record<string, string>;
  precios: Record<string, PrecioLista>;
  movil: boolean;
  horaConsulta: string;
  colapsandoTicker: string | null;
  onVolver: () => void;
  onAnadir: () => void;
  onElegirEmpresa: (ticker: string) => void;
  onOpciones: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: lista.nombre })}>
      <Barra
        titulo={lista.nombre}
        movil={movil}
        onVolver={movil ? onVolver : undefined}
        acciones={(
          <>
            <BotonBarra etiqueta={t("seguimiento_anadir_empresa")} glifo="mas" onClick={onAnadir} />
            <BotonOpciones onClick={onOpciones} />
          </>
        )}
      />
      {lista.items.length > 0 && (
        <section className="mi-card sg-tarjeta">
          <ul className="fi-lista-plana">
            {lista.items.map((ticker) => {
              const nombre = nombres[ticker] ?? ticker;
              const dato = precios[ticker.toUpperCase()];
              const precio = dato?.precio ?? null;
              const hoy = dato?.hoy ?? null;
              const tono = claseRetorno(hoy, 1);
              const clase = tono ? ` ${tono}` : " neutro";
              return (
                <FilaColapsable key={ticker} colapsa={colapsandoTicker === ticker}>
                  <button type="button" className="fi-emp-fila" data-repone={ticker}
                    disabled={colapsandoTicker === ticker} onClick={() => onElegirEmpresa(ticker)}>
                    <span className="fi-emp-izq">
                      <b>{nombre !== ticker ? `${ticker} · ${nombre}` : ticker}</b>
                      <small className="num">{precio !== null ? dolares(precio, locale) : "-"}</small>
                    </span>
                    <span className={`lv-pildora num${clase}`}>
                      {hoy === null ? "-" : porcentaje(hoy, 1, locale)}
                    </span>
                  </button>
                </FilaColapsable>
              );
            })}
          </ul>
        </section>
      )}
      <button type="button" className="mi-boton-neu sg-nueva" onClick={onAnadir}>
        {t("seguimiento_anadir_empresa")}
      </button>
      {movil && <HoraConsulta hora={horaConsulta} />}
    </div>
  );
}
