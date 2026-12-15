"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { localeTag, normalizeLocale } from "@/i18n/locale";
import {
  calcularActivos,
  formatearDiaSemana,
  formatearFechaLarga,
  mensajeErrorActivos,
  type CatalogoActivos,
  type MonedaActivos,
  type ResultadoActivos,
} from "@/lib/liga/activos";
import { BloqueResultado } from "../_ui/BloqueResultado";
import { CampoNumerico } from "../_ui/CampoNumerico";
import {
  crearFormateadores,
  formatearEntradaInicial,
  validarCampo,
  type TraductorCalc,
} from "../_ui/formato";
import { exportarTarjetaPng, type FilaTarjetaPng } from "../_ui/tarjetaPng";
import { SelectorActivo } from "./SelectorActivo";
import "./activos.css";

const MONEDAS = ["EUR", "USD"] as const;

export interface CalculadoraActivosProps {
  ejemploInicial: ResultadoActivos;
  catalogo: CatalogoActivos;
}

const ESPERA_CALCULO_MS = 250;

function claveConsulta(ticker: string, compra: string, venta: string, importe: number, moneda: MonedaActivos): string {
  return `${ticker}|${compra}|${venta}|${importe}|${moneda}`;
}

export function CalculadoraActivos({ ejemploInicial, catalogo }: CalculadoraActivosProps) {
  const tRaw = useTranslations();
  const t: TraductorCalc = useCallback((clave, valores) => tRaw(clave, valores), [tRaw]);
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const tag = localeTag(idioma);
  const fmt = useMemo(() => crearFormateadores(idioma), [idioma]);

  const [ticker, setTicker] = useState(ejemploInicial.activo.ticker);
  const [importeTxt, setImporteTxt] = useState(() => formatearEntradaInicial(ejemploInicial.importe, idioma));
  const [compra, setCompra] = useState(ejemploInicial.activo.compra.fecha_pedida);
  const [venta, setVenta] = useState(ejemploInicial.activo.venta.fecha_pedida);
  const [moneda, setMoneda] = useState<MonedaActivos>(ejemploInicial.moneda);

  const [resultado, setResultado] = useState<ResultadoActivos>(ejemploInicial);
  const [errorApi, setErrorApi] = useState("");
  const [cargando, setCargando] = useState(false);

  const ultimaClaveRef = useRef(
    claveConsulta(
      ejemploInicial.activo.ticker,
      ejemploInicial.activo.compra.fecha_pedida,
      ejemploInicial.activo.venta.fecha_pedida,
      ejemploInicial.importe,
      ejemploInicial.moneda,
    ),
  );

  const activoCatalogo = useMemo(
    () => catalogo.activos.find((a) => a.ticker === ticker) ?? null,
    [catalogo.activos, ticker],
  );

  const cImporte = validarCampo(importeTxt, { min: 1, max: 1e9 }, fmt, t);

  const errorFechas = useMemo(() => {
    if (!compra || !venta) return t("activos_err_fechas_vacias");
    if (compra >= venta) return t("activos_err_compra_venta");
    if (activoCatalogo?.primer_dia && compra < activoCatalogo.primer_dia) {
      return t("activos_err_fecha_anterior_empresa", {
        activo: activoCatalogo.ticker,
        fecha: formatearFechaLarga(activoCatalogo.primer_dia, idioma),
      });
    }
    return "";
  }, [compra, venta, activoCatalogo, idioma, t]);

  const consultaValida = useMemo(
    () =>
      cImporte.valor !== null && !errorFechas
        ? { ticker, compra, venta, importe: cImporte.valor, moneda }
        : null,
    [cImporte.valor, errorFechas, ticker, compra, venta, moneda],
  );

  useEffect(() => {
    if (!consultaValida) return;
    const clave = claveConsulta(
      consultaValida.ticker,
      consultaValida.compra,
      consultaValida.venta,
      consultaValida.importe,
      consultaValida.moneda,
    );
    if (clave === ultimaClaveRef.current) return;

    const controller = new AbortController();
    const temporizador = setTimeout(() => {
      setCargando(true);
      setErrorApi("");
      void calcularActivos(consultaValida, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setCargando(false);
          if (res.ok) {
            ultimaClaveRef.current = clave;
            setResultado(res.datos);
            setErrorApi("");
          } else {
            ultimaClaveRef.current = "";
            const nombrePorTicker = (tk: string) =>
              catalogo.activos.find((a) => a.ticker === tk)?.ticker ?? tk;
            setErrorApi(mensajeErrorActivos(res.error, idioma, t, nombrePorTicker));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setCargando(false);
        });
    }, ESPERA_CALCULO_MS);

    return () => {
      clearTimeout(temporizador);
      controller.abort();
    };
  }, [consultaValida, catalogo.activos, idioma, t]);

  const fmtDinero = useMemo(
    () =>
      new Intl.NumberFormat(tag, {
        style: "currency",
        currency: resultado.moneda,
        maximumFractionDigits: 2,
        useGrouping: "always",
      }),
    [tag, resultado.moneda],
  );

  const fmtUsd = useMemo(
    () =>
      new Intl.NumberFormat(tag, {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 2,
        useGrouping: "always",
      }),
    [tag],
  );

  const fmtPct = useMemo(
    () =>
      new Intl.NumberFormat(tag, {
        style: "percent",
        maximumFractionDigits: 1,
        signDisplay: "exceptZero",
      }),
    [tag],
  );

  const fmtTasa = useMemo(
    () =>
      new Intl.NumberFormat(tag, {
        minimumFractionDigits: 4,
        maximumFractionDigits: 4,
      }),
    [tag],
  );

  const fmtPuntos = useMemo(
    () =>
      new Intl.NumberFormat(tag, {
        maximumFractionDigits: 1,
        signDisplay: "exceptZero",
      }),
    [tag],
  );

  const errorLocal = cImporte.error ? t("calc_revisa") : errorFechas;
  const errorMostrado = errorLocal || errorApi;
  const difDinero = resultado.activo.importe_final - resultado.referencia.importe_final;
  const difPuntos = resultado.diferencia * 100;

  const exportar = () => {
    if (errorMostrado) return;
    const fechaCompra = formatearFechaLarga(resultado.activo.compra.dia, idioma);
    const fechaVenta = formatearFechaLarga(resultado.activo.venta.dia, idioma);
    const ultimoDato = formatearFechaLarga(resultado.ultimo_dato, idioma);
    const difTexto = `${difDinero > 0 ? "+" : ""}${fmtDinero.format(difDinero)}`;
    const filasPng: FilaTarjetaPng[] = [
      [t("activos_tarjeta_fila_rent"), fmtPct.format(resultado.activo.rentabilidad), resultado.activo.rentabilidad >= 0],
      [t("activos_tarjeta_fila_ref"), fmtDinero.format(resultado.referencia.importe_final), false],
      [t("activos_tarjeta_fila_dif"), difTexto, difDinero >= 0],
    ];
    exportarTarjetaPng({
      nombre: `activos-${resultado.activo.ticker.toLowerCase()}`,
      titulo: t("calc_activos_nombre"),
      etiqueta: t("activos_tarjeta_etiqueta", {
        importe: fmtDinero.format(resultado.importe),
        activo: resultado.activo.ticker,
        compra: fechaCompra,
        venta: fechaVenta,
      }),
      cifra: fmtDinero.format(resultado.activo.importe_final),
      filas: filasPng,
      pie: t("activos_tarjeta_pie", { ultimoDato }),
      pieMarca: t("calc_tarjeta_pie"),
    });
  };

  const fechaMin = activoCatalogo?.primer_dia ?? undefined;
  const fechaMax = catalogo.ultimo_dato ?? resultado.ultimo_dato;

  return (
    <>
      <div className="calc-grid">
        <form className="calc-form-card" noValidate onSubmit={(e) => e.preventDefault()} aria-label={t("calc_form_aria")}>
          <div className="calc-grupo-campos">
            <h2>{t("activos_grupo_compra")}</h2>

            <SelectorActivo
              activos={catalogo.activos}
              valor={ticker}
              onChange={setTicker}
              idioma={idioma}
              t={t}
            />

            <CampoNumerico
              id="importe"
              etiqueta={t("activos_campo_importe")}
              valor={importeTxt}
              onChange={setImporteTxt}
              unidad={moneda === "EUR" ? "€" : "$"}
              error={cImporte.error}
              aviso={cImporte.aviso}
            />

            <div className="calc-campo" data-error={errorFechas ? "true" : "false"}>
              <label htmlFor="compra">{t("activos_campo_compra")}</label>
              <div className="calc-entrada">
                <input
                  id="compra"
                  type="date"
                  value={compra}
                  min={fechaMin}
                  max={fechaMax}
                  onChange={(e) => setCompra(e.target.value)}
                  aria-invalid={errorFechas ? "true" : "false"}
                  aria-describedby={errorFechas ? "fechas-error" : undefined}
                />
              </div>
            </div>

            <div className="calc-campo" data-error={errorFechas ? "true" : "false"}>
              <label htmlFor="venta">{t("activos_campo_venta")}</label>
              <div className="calc-entrada">
                <input
                  id="venta"
                  type="date"
                  value={venta}
                  min={fechaMin}
                  max={fechaMax}
                  onChange={(e) => setVenta(e.target.value)}
                  aria-invalid={errorFechas ? "true" : "false"}
                  aria-describedby={errorFechas ? "fechas-error" : undefined}
                />
              </div>
              {errorFechas ? (
                <span id="fechas-error" className="calc-error" role="alert">
                  {errorFechas}
                </span>
              ) : null}
            </div>
          </div>

          <div className="calc-grupo-campos">
            <h2>{t("activos_grupo_moneda")}</h2>
            <div className="act-segmentado" role="radiogroup" aria-label={t("activos_moneda_aria")}>
              {MONEDAS.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={moneda === m}
                  tabIndex={moneda === m ? 0 : -1}
                  onClick={() => setMoneda(m)}
                  onKeyDown={(ev) => {
                    const paso = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1
                      : ev.key === "ArrowLeft" || ev.key === "ArrowUp" ? -1 : 0;
                    if (!paso) return;
                    ev.preventDefault();
                    const otra = MONEDAS[(MONEDAS.indexOf(m) + paso + MONEDAS.length) % MONEDAS.length];
                    setMoneda(otra);
                    (ev.currentTarget.parentElement?.querySelector(`[data-moneda="${otra}"]`) as HTMLElement | null)?.focus();
                  }}
                  data-moneda={m}
                >
                  {m === "EUR" ? t("activos_moneda_eur") : t("activos_moneda_usd")}
                </button>
              ))}
            </div>
            <p className="act-nota-campo">{t("activos_moneda_nota")}</p>
          </div>
        </form>

        <BloqueResultado
          ariaLabel={t("calc_resultado_aria")}
          textoExportar={!errorMostrado ? t("calc_exportar") : undefined}
          onExportar={!errorMostrado ? exportar : undefined}
        >
          {cargando && consultaValida ? (
            <p className="act-cargando" role="status">
              {t("activos_calculando")}
            </p>
          ) : null}

          {errorMostrado ? (
            <p className="calc-aviso" role="alert">
              {errorMostrado}
            </p>
          ) : (
            <>
              <div className="act-comparativa">
                <div>
                  <p className="calc-etiqueta">
                    {resultado.activo.nombre} ({resultado.activo.ticker})
                  </p>
                  <p className="calc-cifra-xl">{fmtDinero.format(resultado.activo.importe_final)}</p>
                  <p className={`act-pct ${resultado.activo.rentabilidad >= 0 ? "act-bueno" : "act-malo"}`}>
                    {fmtPct.format(resultado.activo.rentabilidad)}
                  </p>
                </div>

                <div>
                  <p className="calc-etiqueta">{t("activos_ref_etiqueta")}</p>
                  <p className="act-cifra-l">{fmtDinero.format(resultado.referencia.importe_final)}</p>
                  <p className={`act-pct ${resultado.referencia.rentabilidad >= 0 ? "act-bueno" : "act-malo"}`}>
                    {fmtPct.format(resultado.referencia.rentabilidad)}
                  </p>
                </div>
              </div>

              <p className={`act-dif ${difDinero >= 0 ? "act-bueno" : "act-malo"}`}>
                {t("activos_diferencia", {
                  importe: `${difDinero > 0 ? "+" : ""}${fmtDinero.format(difDinero)}`,
                  puntos: t("activos_puntos", { valor: fmtPuntos.format(difPuntos) }),
                })}
              </p>

              <dl className="calc-desglose">
                <div>
                  <dt>{t("activos_fila_ganancia")}</dt>
                  <dd className={resultado.activo.ganancia >= 0 ? "calc-bueno" : "act-malo"}>
                    {resultado.activo.ganancia > 0 ? "+" : ""}
                    {fmtDinero.format(resultado.activo.ganancia)}
                  </dd>
                </div>
                <div>
                  <dt>{t("activos_fila_dividendos")}</dt>
                  <dd>{fmtDinero.format(resultado.activo.dividendos_importe)}</dd>
                </div>
                <div>
                  <dt>{t("activos_fila_sin_dividendos")}</dt>
                  <dd>{fmtPct.format(resultado.activo.rentabilidad_sin_dividendos)}</dd>
                </div>
                {resultado.cambio ? (
                  <>
                    <div>
                      <dt>{t("activos_fila_usd")}</dt>
                      <dd>{fmtPct.format(resultado.activo.rentabilidad_usd)}</dd>
                    </div>
                    <div>
                      <dt>{t("activos_fila_fx")}</dt>
                      <dd>{fmtPct.format(resultado.cambio.variacion)}</dd>
                    </div>
                  </>
                ) : null}
              </dl>

              <ul className="act-traza">
                <li>
                  <b>{t("activos_traza_compra")}</b>{" "}
                  {t("activos_traza_dia", {
                    diaSemana: formatearDiaSemana(resultado.activo.compra.dia, idioma),
                    fecha: formatearFechaLarga(resultado.activo.compra.dia, idioma),
                  })}
                  {resultado.activo.compra.dia !== resultado.activo.compra.fecha_pedida
                    ? ` ${t("activos_traza_no_sesion", {
                        diaSemana: formatearDiaSemana(resultado.activo.compra.fecha_pedida, idioma),
                      })}`
                    : ""}
                  . {t("activos_traza_precio", { precio: fmtUsd.format(resultado.activo.compra.precio) })}
                  {resultado.cambio
                    ? ` ${t("activos_traza_fx", { tasa: fmtTasa.format(resultado.cambio.compra.tasa) })}`
                    : ""}
                </li>
                <li>
                  <b>{t("activos_traza_venta")}</b>{" "}
                  {t("activos_traza_dia", {
                    diaSemana: formatearDiaSemana(resultado.activo.venta.dia, idioma),
                    fecha: formatearFechaLarga(resultado.activo.venta.dia, idioma),
                  })}
                  {resultado.activo.venta.dia !== resultado.activo.venta.fecha_pedida
                    ? ` ${t("activos_traza_no_sesion", {
                        diaSemana: formatearDiaSemana(resultado.activo.venta.fecha_pedida, idioma),
                      })}`
                    : ""}
                  . {t("activos_traza_precio", { precio: fmtUsd.format(resultado.activo.venta.precio) })}
                  {resultado.cambio
                    ? ` ${t("activos_traza_fx", { tasa: fmtTasa.format(resultado.cambio.venta.tasa) })}`
                    : ""}
                </li>
                <li>
                  {t("activos_traza_ultimo_dato", {
                    fecha: formatearFechaLarga(resultado.ultimo_dato, idioma),
                  })}
                </li>
              </ul>
            </>
          )}
        </BloqueResultado>
      </div>

      <div className="act-guia-wrap">
        <Link className="act-guia-enlace" href="/aprender/comparar-cartera-con-el-sp-500">
          <span className="act-guia-etiqueta">{t("activos_guia_etiqueta")}</span>
          <span className="act-guia-titulo">{t("activos_guia_titulo")}</span>
          <span className="act-guia-desc">{t("activos_guia_desc")}</span>
        </Link>
      </div>
    </>
  );
}
