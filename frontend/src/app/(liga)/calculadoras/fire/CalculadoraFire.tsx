"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { mesesHastaObjetivo, objetivoFire, tasaReal } from "@/lib/calculos";
import { BloqueResultado } from "../_ui/BloqueResultado";
import { CampoNumerico } from "../_ui/CampoNumerico";
import {
  crearFormateadores,
  formatearAvance,
  formatearDuracion,
  formatearEntradaInicial,
  validarCampo,
  type TraductorCalc,
} from "../_ui/formato";
import { exportarTarjetaPng, type FilaTarjetaPng } from "../_ui/tarjetaPng";

export const INICIO_FIRE = {
  gasto: 2000,
  retirada: 4,
  capital: 10000,
  aporte: 1000,
  tasa: 7,
  inflacion: 2.5,
} as const;

export function CalculadoraFire({ anioBase, mesBase }: { anioBase: number; mesBase: number }) {
  const tRaw = useTranslations();
  const t: TraductorCalc = (clave, valores) => tRaw(clave, valores);
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const fmt = useMemo(() => crearFormateadores(idioma), [idioma]);

  const [gastoTxt, setGastoTxt] = useState(() => formatearEntradaInicial(INICIO_FIRE.gasto, idioma));
  const [retiradaTxt, setRetiradaTxt] = useState(() => formatearEntradaInicial(INICIO_FIRE.retirada, idioma));
  const [capitalTxt, setCapitalTxt] = useState(() => formatearEntradaInicial(INICIO_FIRE.capital, idioma));
  const [aporteTxt, setAporteTxt] = useState(() => formatearEntradaInicial(INICIO_FIRE.aporte, idioma));
  const [tasaTxt, setTasaTxt] = useState(() => formatearEntradaInicial(INICIO_FIRE.tasa, idioma));
  const [inflTxt, setInflTxt] = useState(() => formatearEntradaInicial(INICIO_FIRE.inflacion, idioma));

  const cGasto = validarCampo(gastoTxt, { min: 1, max: 1e6 }, fmt, t);
  const cRetirada = validarCampo(retiradaTxt, { min: 0.5, max: 10 }, fmt, t);
  const cCapital = validarCampo(capitalTxt, { min: 0, max: 1e10 }, fmt, t);
  const cAporte = validarCampo(aporteTxt, { min: 0, max: 1e7 }, fmt, t);
  const cTasa = validarCampo(tasaTxt, { min: 0, max: 30 }, fmt, t);
  const cInfl = validarCampo(inflTxt, { min: 0, max: 20 }, fmt, t);

  const validos =
    cGasto.valor !== null &&
    cRetirada.valor !== null &&
    cCapital.valor !== null &&
    cAporte.valor !== null &&
    cTasa.valor !== null &&
    cInfl.valor !== null;

  const resultado = useMemo(() => {
    if (!validos) return null;
    const gasto = cGasto.valor!;
    const retirada = cRetirada.valor!;
    const capital = cCapital.valor!;
    const aporte = cAporte.valor!;
    const tasa = cTasa.valor!;
    const infl = cInfl.valor!;
    const objetivo = objetivoFire({ gastoMensual: gasto, retirada: retirada / 100 });
    const real = tasaReal(tasa / 100, infl / 100);
    const meses = mesesHastaObjetivo({ capital, aporte, tasaAnual: real, objetivo });
    const avance = objetivo > 0 ? Math.min(1, capital / objetivo) : 1;
    const entonces = meses ? objetivo * Math.pow(1 + infl / 100, meses / 12) : objetivo;
    const conInfl = Boolean(meses && infl > 0);
    const fecha = meses ? new Date(Date.UTC(anioBase, mesBase + meses, 15)) : null;
    return { gasto, retirada, capital, aporte, tasa, infl, objetivo, meses, avance, entonces, conInfl, fecha };
  }, [validos, cGasto.valor, cRetirada.valor, cCapital.valor, cAporte.valor, cTasa.valor, cInfl.valor, anioBase, mesBase]);

  const tiempoTexto = !resultado
    ? ""
    : resultado.meses === null
      ? t("calc_fire_nunca")
      : resultado.meses === 0
        ? t("calc_fire_ya")
        : formatearDuracion(resultado.meses, t);

  const cuandoTexto = resultado?.fecha ? fmt.mesAnio.format(resultado.fecha) : "";
  const avanceTxt = resultado ? formatearAvance(resultado.avance, t) : "";

  const exportar = () => {
    if (!resultado) return;
    const { gasto, retirada, capital, aporte, tasa, infl, objetivo, meses, entonces, conInfl } = resultado;
    const filasPng: FilaTarjetaPng[] = [
      [t("calc_fire_fila_tiempo"), tiempoTexto, Boolean(meses)],
      ...(cuandoTexto ? [[t("calc_fire_fila_fecha"), cuandoTexto, false] as FilaTarjetaPng] : []),
      conInfl
        ? [t("calc_fire_tarjeta_entonces", { inflacion: fmt.pct(infl) }), fmt.eur.format(entonces), false]
        : [t("calc_fire_tarjeta_hoy"), t("calc_fire_tarjeta_hoy_valor", { avance: avanceTxt }), false],
    ];
    exportarTarjetaPng({
      nombre: "fire",
      titulo: t("calc_fire_nombre"),
      etiqueta: t("calc_fire_etiqueta"),
      cifra: fmt.eur.format(objetivo),
      filas: filasPng,
      pie: t("calc_fire_tarjeta_pie", {
        gasto: fmt.eur.format(gasto),
        retirada: fmt.pct(retirada),
        capital: fmt.eur.format(capital),
        aporte: fmt.eur.format(aporte),
        tasa: fmt.pct(tasa),
        inflacion: fmt.pct(infl),
      }),
      pieMarca: t("calc_tarjeta_pie"),
    });
  };

  return (
    <div className="calc-grid">
      <form className="calc-form-card" noValidate onSubmit={(e) => e.preventDefault()} aria-label={t("calc_form_aria")}>
        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_objetivo")}</h2>
          <CampoNumerico
            id="gasto"
            etiqueta={t("calc_fire_campo_gasto")}
            valor={gastoTxt}
            onChange={setGastoTxt}
            unidad="€"
            error={cGasto.error}
            aviso={cGasto.aviso}
          />
          <CampoNumerico
            id="retirada"
            etiqueta={t("calc_fire_campo_retirada")}
            valor={retiradaTxt}
            onChange={setRetiradaTxt}
            unidad="%"
            error={cRetirada.error}
            aviso={cRetirada.aviso}
          />
        </div>

        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_partida")}</h2>
          <CampoNumerico
            id="capital"
            etiqueta={t("calc_fire_campo_capital")}
            valor={capitalTxt}
            onChange={setCapitalTxt}
            unidad="€"
            error={cCapital.error}
            aviso={cCapital.aviso}
          />
          <CampoNumerico
            id="aporte"
            etiqueta={t("calc_campo_aporte")}
            valor={aporteTxt}
            onChange={setAporteTxt}
            unidad="€"
            error={cAporte.error}
            aviso={cAporte.aviso}
          />
          <CampoNumerico
            id="tasa"
            etiqueta={t("calc_campo_tasa")}
            valor={tasaTxt}
            onChange={setTasaTxt}
            unidad="%"
            error={cTasa.error}
            aviso={cTasa.aviso}
          />
          <CampoNumerico
            id="inflacion"
            etiqueta={t("calc_campo_inflacion")}
            valor={inflTxt}
            onChange={setInflTxt}
            unidad="%"
            error={cInfl.error}
            aviso={cInfl.aviso}
          />
        </div>
      </form>

      <BloqueResultado
        ariaLabel={t("calc_resultado_aria")}
        textoExportar={resultado ? t("calc_exportar") : undefined}
        onExportar={resultado ? exportar : undefined}
      >
        {!resultado ? (
          <p className="calc-aviso">{t("calc_revisa")}</p>
        ) : (
          <>
            <p className="calc-etiqueta">{t("calc_fire_etiqueta")}</p>
            <p className="calc-cifra-xl">{fmt.eur.format(resultado.objetivo)}</p>
            <div
              className="calc-fire-barra"
              role="progressbar"
              aria-label={t("calc_fire_progreso_aria")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.floor(resultado.avance * 100)}
            >
              <span style={{ width: `${(resultado.avance * 100).toFixed(1)}%` }} />
            </div>
            <p className="calc-meta">{t("calc_fire_meta", { avance: avanceTxt })}</p>
            {resultado.conInfl ? (
              <p className="calc-equivale">
                {t("calc_fire_equivale", {
                  inflacion: fmt.pct(resultado.infl),
                  importe: fmt.eur.format(resultado.entonces),
                })}
              </p>
            ) : null}
            <dl className="calc-desglose">
              <div>
                <dt>{t("calc_fire_fila_tiempo")}</dt>
                <dd>{tiempoTexto}</dd>
              </div>
              {cuandoTexto ? (
                <div>
                  <dt>{t("calc_fire_fila_fecha")}</dt>
                  <dd>{cuandoTexto}</dd>
                </div>
              ) : null}
            </dl>
          </>
        )}
      </BloqueResultado>
    </div>
  );
}
