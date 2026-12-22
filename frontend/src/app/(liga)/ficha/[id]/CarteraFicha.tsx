"use client";

// Cartera de la ficha como en la app: nombres de empresa, compra media, filas planas y tabla alineada en escritorio.

import { useState } from "react";
import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { localeTag, normalizeLocale } from "@/i18n/locale";
import {
  previsualizarSeleccion,
  type Ficha,
  type PreviewSeleccion,
  type Receta,
  type RendimientoFicha,
} from "@/lib/liga/api";
import { clavePreviewHoy, useCache } from "@/lib/liga/cache";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { Hoja } from "../../_ui/Hoja";
import { claseDe } from "../../liga/ListaRanking";
import { HojaEmpresa } from "./HojaEmpresa";
import { BloquePrivado } from "./MetodologiaFicha";

const NB = "\u00A0";

type RecetaExt = Receta & { nombres?: Record<string, string> };
type RendimientoExt = RendimientoFicha & { compras?: Record<string, number> };

const MOTIVOS: Record<string, string> = {
  excluida_manual: "strategies_evidence_manual_exclusion",
  metodologia_cambiada: "strategies_evidence_method_changed",
  regla_no_cumplida: "strategies_evidence_rule_failed",
  sigue_elegible_sin_entrar: "strategies_evidence_still_eligible",
  no_disponible: "strategies_evidence_unavailable",
};

const ETIQUETA_PESO: Record<string, string> = {
  negocio: "app_ficha_nota_negocio",
  precio: "app_ficha_nota_precio",
  deuda: "app_ficha_nota_deuda",
  pronto: "app_ficha_nota_pronto",
  pregunta: "strategies_weight_question",
};

type Dato = "sem" | "peso" | "vs" | "entrada";
const ETIQUETA_DATO: Record<Dato, string> = {
  sem: "app_ficha_dato_semana",
  peso: "app_ficha_dato_peso",
  vs: "app_ficha_dato_vs",
  entrada: "app_ficha_dato_compra",
};

export const ICONO_CHEV = (
  <svg className="chev" viewBox="0 0 8 14" fill="none" stroke="currentColor" strokeWidth={2}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m1 1 6 6-6 6" />
  </svg>
);

type Fila = {
  ticker: string;
  nombre: string;
  peso: number;
  semana: number | null;
  precio: number | null;
  compraMedia: number | null;
  vs: number | null;
  entrada: number | null;
};

export function CarteraFicha({
  ficha,
  nuevas,
  cierreVentana,
  escritorio = false,
  tickerInicial = null,
}: {
  ficha: Ficha;
  nuevas: string[];
  cierreVentana?: string | null;
  escritorio?: boolean;
  tickerInicial?: string | null;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [indice, setIndice] = useState(0);
  const [ticker, setTicker] = useState<string | null>(tickerInicial);
  const [metodoAbierto, setMetodoAbierto] = useState(false);

  const mercado = ficha.mercado ?? null;
  const rendimiento = (ficha.rendimiento ?? null) as RendimientoExt | null;
  const receta = (ficha.receta ?? null) as RecetaExt | null;
  const omega = ficha.casa === "omega";
  const evidencia = omega ? null : rendimiento?.evidencia ?? null;
  const sp = mercado?.sp500 ?? null;

  const etiqueta = localeTag(locale);
  const uno = new Intl.NumberFormat(etiqueta, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const dos = new Intl.NumberFormat(etiqueta, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const diaMes = (valor: string) => {
    const d = new Date(valor);
    if (Number.isNaN(d.getTime())) return valor;
    return new Intl.DateTimeFormat(etiqueta, { day: "numeric", month: "short", timeZone: "UTC" })
      .format(d).replace(".", "");
  };

  const porTicker = new Map(ficha.posiciones.map((p) => [p.ticker, p]));
  const nombresReceta = receta?.nombres ?? {};
  const nombreCorto = (tk: string) => porTicker.get(tk)?.nombre || nombresReceta[tk] || tk;
  const compras = rendimiento?.compras ?? {};

  // Sin cartera formada se enseña la que entraría hoy, con la misma caché que en Mías.
  const sinFormar = ficha.posiciones.length === 0 && !ficha.casa && Boolean(receta);
  const { datos: preview } = useCache<PreviewSeleccion | string>(
    sinFormar && receta ? clavePreviewHoy(ficha.id, receta.id) : null,
    () => previsualizarSeleccion({
      idea: receta!.idea,
      reglas: receta!.reglas,
      excluidas: receta!.excluidas ?? [],
      pregunta: receta!.pregunta,
      pesos: receta!.pesos,
      n_empresas: receta!.n_empresas,
      reparto: receta!.reparto,
      max_por_sector: receta!.max_por_sector,
    }),
    300_000,
  );
  const previa = typeof preview === "object" && preview ? preview : null;

  const filas: Fila[] = evidencia
    ? evidencia.posiciones.map((p) => {
      const pos = porTicker.get(p.ticker);
      const compra = compras[p.ticker] ?? (pos?.entrada_precio != null ? Number(pos.entrada_precio) : null);
      return {
        ticker: p.ticker,
        nombre: nombreCorto(p.ticker),
        peso: Number(p.peso),
        semana: mercado?.empresas[p.ticker]?.rentabilidad ?? null,
        precio: mercado?.empresas[p.ticker]?.precio ?? null,
        compraMedia: compra,
        vs: p.rendimiento.estado === "disponible" ? p.rendimiento.diferencia_pp : null,
        entrada: null,
      };
    })
    : ficha.posiciones.map((p) => ({
      ticker: p.ticker,
      nombre: p.nombre || nombresReceta[p.ticker] || p.ticker,
      peso: Number(p.peso ?? 0),
      semana: mercado?.empresas[p.ticker]?.rentabilidad ?? null,
      precio: mercado?.empresas[p.ticker]?.precio ?? (omega && p.precio != null ? Number(p.precio) : null),
      compraMedia: compras[p.ticker] ?? (p.entrada_precio != null ? Number(p.entrada_precio) : null),
      vs: null,
      entrada: omega && p.retorno != null ? Number(p.retorno) : null,
    }));

  if (filas.length === 0 && previa && previa.elegidas.length > 0) {
    return (
      <div className="fi-cartera">
        <ul className="fi-lista-plana">
          {previa.elegidas.map((e, i) => (
            <li className={`fi-emp-fila${i > 0 ? " sep" : ""}`} key={e.ticker}>
              <div className="fi-emp-izq">
                <b>{e.corto?.trim() || e.nombre?.trim() || e.ticker}</b>
                <small>{t("app_ficha_entraria_sub")}</small>
              </div>
              <span className="lv-pildora num">{`${uno.format(e.peso)}${NB}%`}</span>
            </li>
          ))}
        </ul>
        <p className="fi-pie">{t("strategies_user_strategy_disclaimer")}</p>
      </div>
    );
  }

  if (filas.length === 0) {
    if (rendimiento?.estado === "privado" && !ficha.casa) {
      return <BloquePrivado titulo={t("app_ficha_privada_cartera_t")} texto={t("app_ficha_privada_d")} />;
    }
    return (
      <p className="fi-pie">
        {ficha.casa && !ficha.casa_metodologia?.pasos.length
          ? t("strategies_house_portfolio_delay_note")
          : t("strategies_no_visible_portfolio")}
      </p>
    );
  }

  const datos: Dato[] = [];
  if (filas.some((x) => x.semana != null)) datos.push("sem");
  datos.push("peso");
  if (omega ? filas.some((x) => x.entrada != null) : filas.some((x) => x.vs != null)) {
    datos.push(omega ? "entrada" : "vs");
  }
  const dato = datos[indice % datos.length] ?? "peso";

  const valorDe = (x: Fila): [string, string] => {
    if (dato === "peso") return [Number.isFinite(x.peso) ? `${uno.format(x.peso)}${NB}%` : "-", ""];
    if (dato === "vs") return x.vs == null ? ["-", ""] : [signo(x.vs, 1, locale), claseDe(x.vs)];
    if (dato === "entrada") return x.entrada == null ? ["-", ""] : [porcentaje(x.entrada, 1, locale), claseDe(x.entrada)];
    if (x.semana == null) return ["-", ""];
    return [porcentaje(x.semana, 1, locale), sp == null ? "" : claseDe(x.semana - sp)];
  };

  const encima = sp == null ? 0 : filas.filter((x) => x.semana != null && x.semana > sp).length;
  const cabecera = omega || !mercado
    ? t("app_ficha_cartera_cab_simple", { count: filas.length })
    : t("app_ficha_cartera_cab", { count: filas.length, above: encima });

  const f = evidencia?.formacion;
  const cambios = evidencia?.cambios ?? null;
  const nuevasEvidencia = cambios?.entradas ?? [];
  const razon = (s: NonNullable<typeof cambios>["salidas"][number]) => {
    const regla = s.causa === "regla_no_cumplida" ? s.reglas.find((r) => r.cumple === false) : undefined;
    return regla ? t("ficha_motivo_regla", { rule: regla.titulo }) : t(MOTIVOS[s.causa] ?? "strategies_evidence_unavailable");
  };
  const pesos = f?.pesos ? Object.entries(f.pesos).filter(([, v]) => v > 0) : [];
  const totalPesos = pesos.reduce((s, [, v]) => s + v, 0) || 1;
  const hora = mercado?.consultado
    ? new Intl.DateTimeFormat(etiqueta, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(mercado.consultado))
    : null;
  const cierraTexto = cierreVentana
    ? new Date(cierreVentana).toLocaleString(etiqueta, { weekday: "long", hour: "2-digit", minute: "2-digit" })
    : null;

  const subtituloDe = (x: Fila, esNueva: boolean) => {
    if (esNueva) return t("app_ficha_nueva_sub", { ticker: x.ticker });
    if (x.compraMedia != null) return t("app_ficha_compra_media", { ticker: x.ticker, precio: `${dos.format(x.compraMedia)}${NB}$` });
    if (x.precio != null) return t("app_ficha_precio_sub", { ticker: x.ticker, precio: `${dos.format(x.precio)}${NB}$` });
    return t("app_ficha_peso_sub", { ticker: x.ticker, peso: `${uno.format(x.peso)}${NB}%` });
  };

  const hayCompra = filas.some((x) => x.compraMedia != null);
  const hayColExtra = omega ? filas.some((x) => x.entrada != null) : filas.some((x) => x.vs != null);
  const invertido = filas.reduce((a, x) => a + (Number.isFinite(x.peso) ? x.peso : 0), 0);
  const caja = Math.max(0, 100 - invertido);
  const hayCaja = !omega && caja > 0.1;
  const valorCaja = dato === "peso"
    ? `${uno.format(caja)}${NB}%`
    : dato === "sem"
      ? porcentaje(0, 1, locale)
      : "-";

  return (
    <div className="fi-cartera">
      {escritorio ? (
        <section className="fi-desk-bloque">
          <div className="fi-desk-sec-cab">
            <h2 className="fi-h2">{t("app_ficha_cartera_h")}</h2>
            <span className="fi-mini">{cabecera}</span>
          </div>
          <div className={`fi-tabla-cartera${hayColExtra ? "" : " sin-extra"}`} role="table" aria-label={t("app_ficha_cartera_h")}>
            <div className="fi-tc-cab" role="row">
              <span role="columnheader">{t("app_ficha_empresa_col")}</span>
              <span role="columnheader" className="der">{t(hayCompra ? "app_ficha_emp_compra_media" : "app_ficha_emp_precio")}</span>
              <span role="columnheader" className="der">{t("app_ficha_dato_peso")}</span>
              <span role="columnheader" className="der">{t("app_ficha_dato_semana")}</span>
              {hayColExtra && (
                <span role="columnheader" className="der">{t(omega ? "app_ficha_dato_compra" : "app_ficha_dato_vs")}</span>
              )}
            </div>
            {filas.map((x) => {
              const esNueva = nuevas.includes(x.ticker) || nuevasEvidencia.includes(x.ticker);
              const claseSem = x.semana != null && sp != null ? claseDe(x.semana - sp) : "";
              const valorExtra = omega ? x.entrada : x.vs;
              const claseExtra = valorExtra != null ? claseDe(valorExtra) : "";
              const precioMostrar = hayCompra ? x.compraMedia : x.precio;
              return (
                <button
                  type="button"
                  key={x.ticker}
                  className="fi-tc-fila"
                  role="row"
                  onClick={() => setTicker(x.ticker)}
                >
                  <span className="fi-tc-emp" role="cell">
                    <b>{x.nombre}</b>
                    <small className={esNueva ? "nuevo" : undefined}>
                      {esNueva ? t("app_ficha_nueva_sub", { ticker: x.ticker }) : x.ticker}
                    </small>
                  </span>
                  <span className="fi-tc-num num der" role="cell">
                    {precioMostrar != null ? `${dos.format(precioMostrar)}${NB}$` : "-"}
                  </span>
                  <span className="fi-tc-num num der" role="cell">
                    {Number.isFinite(x.peso) ? `${uno.format(x.peso)}${NB}%` : "-"}
                  </span>
                  <span className={`fi-tc-num num der${claseSem ? ` ${claseSem}-t` : ""}`} role="cell">
                    {x.semana != null ? porcentaje(x.semana, 1, locale) : "-"}
                  </span>
                  {hayColExtra && (
                    <span className={`fi-tc-num num der${claseExtra ? ` ${claseExtra}-t` : ""}`} role="cell">
                      {valorExtra == null
                        ? "-"
                        : omega
                          ? porcentaje(valorExtra, 1, locale)
                          : signo(valorExtra, 1, locale)}
                    </span>
                  )}
                </button>
              );
            })}
            {hayCaja && (
              <div className="fi-tc-fila fi-tc-caja" role="row">
                <span className="fi-tc-emp" role="cell">
                  <b>{t("app_ficha_caja")}</b>
                  <small>{t("app_ficha_caja_sub")}</small>
                </span>
                <span className="fi-tc-num num der" role="cell">-</span>
                <span className="fi-tc-num num der" role="cell">{`${uno.format(caja)}${NB}%`}</span>
                <span className="fi-tc-num num der" role="cell">{porcentaje(0, 1, locale)}</span>
                {hayColExtra && <span className="fi-tc-num num der" role="cell">-</span>}
              </div>
            )}
          </div>
        </section>
      ) : (
        <div>
          <p className="fi-lista-cab">
            <span>{cabecera}</span>
            {datos.length > 1 ? (
              <button type="button" className="fi-cab-ciclo" onClick={() => setIndice(indice + 1)}>
                {t(ETIQUETA_DATO[dato])}
              </button>
            ) : (
              <span className="fi-cab-fijo">{t(ETIQUETA_DATO[dato])}</span>
            )}
          </p>
          <ul className="fi-lista-plana">
            {filas.map((x, i) => {
              const [texto, clase] = valorDe(x);
              const esNueva = nuevas.includes(x.ticker) || nuevasEvidencia.includes(x.ticker);
              return (
                <li className={`fi-emp-fila${i > 0 ? " sep" : ""}`} key={x.ticker}>
                  <button type="button" className="fi-emp-abre" onClick={() => setTicker(x.ticker)}>
                    <b>{x.nombre}</b>
                    <small className={esNueva ? "nuevo" : undefined}>{subtituloDe(x, esNueva)}</small>
                  </button>
                  <button
                    type="button"
                    className={`lv-pildora${clase ? ` ${clase}` : ""}`}
                    aria-label={`${texto}, ${t("league_cambiar_dato")}`}
                    onClick={() => setIndice(indice + 1)}
                  >
                    {texto}
                  </button>
                </li>
              );
            })}
            {hayCaja && (
              <li className="fi-emp-fila sep">
                <div className="fi-emp-izq">
                  <b>{t("app_ficha_caja")}</b>
                  <small>{t("app_ficha_caja_sub")}</small>
                </div>
                <button
                  type="button"
                  className="lv-pildora"
                  aria-label={`${valorCaja}, ${t("league_cambiar_dato")}`}
                  onClick={() => setIndice(indice + 1)}
                >
                  {valorCaja}
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {ficha.es_dueno && cierraTexto && (
        <Link className="fi-fila-enlace sep" href={`/crear/${ficha.id}`}>
          <span className="fi-emp-izq">
            <b>{t("app_ficha_cambiar_cartera")}</b>
            <small>{t("app_ficha_hasta_cierra", { cierra: cierraTexto })}</small>
          </span>
          {ICONO_CHEV}
        </Link>
      )}

      {f && !f.receta_vigente && <p className="fi-pie">{t("strategies_evidence_method_changed_note")}</p>}
      {f?.estado_foto === "sin_datos" && <p className="fi-pie">{t("strategies_evidence_photo_missing")}</p>}
      {f?.estado_reglas === "version_no_soportada" && <p className="fi-pie">{t("strategies_evidence_rule_version_unsupported")}</p>}

      {f && !f.receta_vigente && (
        <>
          <button type="button" className="fi-fila-enlace acento sep" onClick={() => setMetodoAbierto(true)}>
            <span>{t("ficha_metodo_historico")}</span>
            {ICONO_CHEV}
          </button>
          <Hoja abierta={metodoAbierto} titulo={t("ficha_metodo_historico")} accion={t("builder_listo")} onCerrar={() => setMetodoAbierto(false)}>
            <div className="fi-hoja-pad fi">
              {f.idea && (
                <section className="fi-emp-sec">
                  <p className="fi-mini">{t("strategies_idea")}</p>
                  <p className="fi-hist-texto">{f.idea}</p>
                </section>
              )}
              {f.reglas.length > 0 && (
                <section className="fi-emp-sec">
                  <p className="fi-mini">{t("app_ficha_reglas_h")}</p>
                  <ul className="fi-lista-plana">
                    {f.reglas.map((r, i) => (
                      <li className={`fi-plana apilada${i > 0 ? " sep" : ""}`} key={r.clave}>
                        <span className="fi-plana-titulo">{r.titulo}</span>
                        <span className="fi-plana-valor">{r.detalle}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {pesos.length > 0 && (
                <section className="fi-emp-sec">
                  <p className="fi-mini">{t("strategies_priorities")}</p>
                  <ul className="fi-lista-plana">
                    {pesos.map(([k, v], i) => (
                      <li className={`fi-plana${i > 0 ? " sep" : ""}`} key={k}>
                        <span className="fi-plana-titulo">{ETIQUETA_PESO[k] ? t(ETIQUETA_PESO[k]) : k}</span>
                        <span className="fi-plana-valor num">{Math.round((v * 100) / totalPesos)}{NB}%</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {f.pregunta && (
                <section className="fi-emp-sec">
                  <p className="fi-mini">{t("strategies_question_label")}</p>
                  <p className="fi-hist-texto">{f.pregunta}</p>
                </section>
              )}
              <section className="fi-emp-sec">
                <p className="fi-mini">{t("ficha_reparto")}</p>
                <p className="fi-hist-texto">
                  {f.n_empresas !== null
                    ? t("app_ficha_resumen_cartera", {
                      count: f.n_empresas,
                      allocation: f.reparto === "igual" ? t("strategies_equal_weights") : t("strategies_score_weights"),
                      sectorLimit: f.max_por_sector
                        ? t("strategies_sector_limit", { count: f.max_por_sector })
                        : t("strategies_no_sector_limit"),
                    })
                    : t("strategies_evidence_recipe_unavailable")}
                </p>
              </section>
            </div>
          </Hoja>
        </>
      )}

      {cambios && f && (cambios.entradas.length > 0 || cambios.salidas.length > 0) && (
        <section className="fi-cambios">
          <h2 className="fi-h2">{t("ficha_cambios_del", { date: diaMes(f.desde) })}</h2>
          <ul className="fi-lista-plana">
            {cambios.entradas.map((tk, i) => (
              <li className={`fi-emp-fila${i > 0 ? " sep" : ""}`} key={`e-${tk}`}>
                <div className="fi-emp-izq">
                  <b>{nombreCorto(tk)}</b>
                  <small className="bien-t">{t("ficha_entra")}</small>
                </div>
              </li>
            ))}
            {cambios.salidas.map((s, i) => (
              <li className={`fi-emp-fila${i > 0 || cambios.entradas.length > 0 ? " sep" : ""}`} key={`s-${s.ticker}`}>
                <div className="fi-emp-izq">
                  <b>{nombreCorto(s.ticker)}</b>
                  <small>{t("app_ficha_sale_por", { reason: razon(s) })}</small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(mercado || !ficha.casa) && (
        <p className="fi-pie">
          {mercado && (hora
            ? t("app_ficha_precios_hora", { time: hora, date: diaMes(mercado.dia) })
            : t("app_ficha_precios_dia", { date: diaMes(mercado.dia) }))}
          {!ficha.casa && <>{mercado && <br />}{t("strategies_user_strategy_disclaimer")}</>}
        </p>
      )}

      <HojaEmpresa ficha={ficha} ticker={ticker} onCerrar={() => setTicker(null)} />
    </div>
  );
}
