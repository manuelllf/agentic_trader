"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { aporteNecesario, valorPresente } from "@/lib/calculos";
import { BloqueResultado } from "../_ui/BloqueResultado";
import { CampoNumerico } from "../_ui/CampoNumerico";
import {
  crearFormateadores,
  formatearEntradaInicial,
  validarCampo,
  type TraductorCalc,
} from "../_ui/formato";
import { exportarTarjetaPng, type FilaTarjetaPng } from "../_ui/tarjetaPng";

export const INICIO_OBJETIVO = {
  objetivo: 100000,
  anios: 15,
  capital: 5000,
  tasa: 6,
  inflacion: 2.5,
} as const;

export function CalculadoraObjetivo() {
  const tRaw = useTranslations();
  const t: TraductorCalc = (clave, valores) => tRaw(clave, valores);
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const fmt = useMemo(() => crearFormateadores(idioma), [idioma]);

  const [objetivoTxt, setObjetivoTxt] = useState(() => formatearEntradaInicial(INICIO_OBJETIVO.objetivo, idioma));
  const [aniosTxt, setAniosTxt] = useState(() => formatearEntradaInicial(INICIO_OBJETIVO.anios, idioma));
  const [capitalTxt, setCapitalTxt] = useState(() => formatearEntradaInicial(INICIO_OBJETIVO.capital, idioma));
  const [tasaTxt, setTasaTxt] = useState(() => formatearEntradaInicial(INICIO_OBJETIVO.tasa, idioma));
  const [inflTxt, setInflTxt] = useState(() => formatearEntradaInicial(INICIO_OBJETIVO.inflacion, idioma));

  const cObjetivo = validarCampo(objetivoTxt, { min: 1, max: 1e10 }, fmt, t);
  const cAnios = validarCampo(aniosTxt, { min: 1, max: 50, entero: true }, fmt, t);
  const cCapital = validarCampo(capitalTxt, { min: 0, max: 1e10 }, fmt, t);
  const cTasa = validarCampo(tasaTxt, { min: 0, max: 30 }, fmt, t);
  const cInfl = validarCampo(inflTxt, { min: 0, max: 20 }, fmt, t);

  const validos =
    cObjetivo.valor !== null &&
    cAnios.valor !== null &&
    cCapital.valor !== null &&
    cTasa.valor !== null &&
    cInfl.valor !== null;

  const resultado = useMemo(() => {
    if (!validos) return null;
    const objetivo = cObjetivo.valor!;
    const anios = cAnios.valor!;
    const capital = cCapital.valor!;
    const tasa = cTasa.valor!;
    const infl = cInfl.valor!;
    const aporte = aporteNecesario({ capital, tasaAnual: tasa / 100, anios, objetivo });
    const hoy = valorPresente(objetivo, infl / 100, anios);
    const aportado = capital + aporte * anios * 12;
    const intereses = objetivo - aportado;
    const ya = aporte === 0;
    const aporteVisible = ya ? 0 : Math.ceil(aporte);
    return { objetivo, anios, capital, tasa, infl, aporteVisible, hoy, aportado, intereses, ya };
  }, [validos, cObjetivo.valor, cAnios.valor, cCapital.valor, cTasa.valor, cInfl.valor]);

  const exportar = () => {
    if (!resultado) return;
    const { objetivo, anios, capital, tasa, infl, aporteVisible, hoy, aportado, intereses } = resultado;
    const filasPng: FilaTarjetaPng[] = [
      [t("calc_objetivo_fila_total"), fmt.eur.format(Math.max(aportado, 0)), false],
      [t("calc_objetivo_fila_intereses"), fmt.eur.format(Math.max(intereses, 0)), true],
      ...(infl > 0
        ? [[t("calc_objetivo_tarjeta_equivale", { inflacion: fmt.pct(infl) }), fmt.eur.format(hoy), false] as FilaTarjetaPng]
        : []),
    ];
    exportarTarjetaPng({
      nombre: "ahorro-mensual",
      titulo: t("calc_objetivo_tarjeta_titulo"),
      etiqueta: t("calc_objetivo_tarjeta_etiqueta", { objetivo: fmt.eur.format(objetivo), anios }),
      cifra: t("calc_objetivo_tarjeta_cifra", { importe: fmt.eur.format(aporteVisible) }),
      filas: filasPng,
      pie: t("calc_objetivo_tarjeta_pie", { capital: fmt.eur.format(capital), tasa: fmt.pct(tasa) }),
      pieMarca: t("calc_tarjeta_pie"),
    });
  };

  return (
    <div className="calc-grid">
      <form className="calc-form-card" noValidate onSubmit={(e) => e.preventDefault()} aria-label={t("calc_form_aria")}>
        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_objetivo")}</h2>
          <CampoNumerico
            id="objetivo"
            etiqueta={t("calc_objetivo_campo_objetivo")}
            valor={objetivoTxt}
            onChange={setObjetivoTxt}
            unidad="€"
            error={cObjetivo.error}
            aviso={cObjetivo.aviso}
          />
          <CampoNumerico
            id="anios"
            etiqueta={t("calc_objetivo_campo_anios")}
            valor={aniosTxt}
            onChange={setAniosTxt}
            unidad={t("calc_unidad_anios")}
            error={cAnios.error}
            aviso={cAnios.aviso}
          />
        </div>

        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_partida")}</h2>
          <CampoNumerico
            id="capital"
            etiqueta={t("calc_objetivo_campo_capital")}
            valor={capitalTxt}
            onChange={setCapitalTxt}
            unidad="€"
            error={cCapital.error}
            aviso={cCapital.aviso}
          />
        </div>

        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_hipotesis")}</h2>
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
            <p className="calc-etiqueta">
              {resultado.ya ? t("calc_objetivo_etiqueta_ya") : t("calc_objetivo_etiqueta")}
            </p>
            <p className="calc-cifra-xl">{fmt.eur.format(resultado.aporteVisible)}</p>
            {resultado.infl > 0 ? (
              <p className="calc-equivale">
                {t("calc_objetivo_equivale", {
                  inflacion: fmt.pct(resultado.infl),
                  objetivo: fmt.eur.format(resultado.objetivo),
                  anios: resultado.anios,
                  importe: fmt.eur.format(resultado.hoy),
                })}
              </p>
            ) : null}
            <dl className="calc-desglose">
              <div>
                <dt>{t("calc_objetivo_fila_total")}</dt>
                <dd>{fmt.eur.format(Math.max(resultado.aportado, 0))}</dd>
              </div>
              <div>
                <dt>{t("calc_objetivo_fila_intereses")}</dt>
                <dd className="calc-bueno">{fmt.eur.format(Math.max(resultado.intereses, 0))}</dd>
              </div>
            </dl>
          </>
        )}
      </BloqueResultado>
    </div>
  );
}
