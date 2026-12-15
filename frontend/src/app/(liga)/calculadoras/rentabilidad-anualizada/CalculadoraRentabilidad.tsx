"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rentabilidadAnualizada, tasaReal } from "@/lib/calculos";
import { BloqueResultado } from "../_ui/BloqueResultado";
import { CampoNumerico } from "../_ui/CampoNumerico";
import {
  crearFormateadores,
  formatearEntradaInicial,
  validarCampo,
  type TraductorCalc,
} from "../_ui/formato";
import { exportarTarjetaPng, type FilaTarjetaPng } from "../_ui/tarjetaPng";

export const INICIO_RENTABILIDAD = {
  inicial: 10000,
  final: 18000,
  anios: 7,
  inflacion: 2.5,
} as const;

export function CalculadoraRentabilidad() {
  const tRaw = useTranslations();
  const t: TraductorCalc = (clave, valores) => tRaw(clave, valores);
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const fmt = useMemo(() => crearFormateadores(idioma), [idioma]);

  const [inicialTxt, setInicialTxt] = useState(() => formatearEntradaInicial(INICIO_RENTABILIDAD.inicial, idioma));
  const [finalTxt, setFinalTxt] = useState(() => formatearEntradaInicial(INICIO_RENTABILIDAD.final, idioma));
  const [aniosTxt, setAniosTxt] = useState(() => formatearEntradaInicial(INICIO_RENTABILIDAD.anios, idioma));
  const [inflTxt, setInflTxt] = useState(() => formatearEntradaInicial(INICIO_RENTABILIDAD.inflacion, idioma));

  const cInicial = validarCampo(inicialTxt, { min: 1, max: 1e10 }, fmt, t);
  const cFinal = validarCampo(finalTxt, { min: 0, max: 1e12 }, fmt, t);
  const cAnios = validarCampo(aniosTxt, { min: 0.1, max: 100 }, fmt, t);
  const cInfl = validarCampo(inflTxt, { min: 0, max: 20 }, fmt, t);

  const validos =
    cInicial.valor !== null &&
    cFinal.valor !== null &&
    cAnios.valor !== null &&
    cInfl.valor !== null;

  const resultado = useMemo(() => {
    if (!validos) return null;
    const inicial = cInicial.valor!;
    const final = cFinal.valor!;
    const anios = cAnios.valor!;
    const infl = cInfl.valor!;
    const total = final / inicial - 1;
    const anual = rentabilidadAnualizada({ inicial, final, anios });
    const real = tasaReal(anual, infl / 100);
    const ganancia = final - inicial;
    return { inicial, final, anios, infl, total, anual, real, ganancia };
  }, [validos, cInicial.valor, cFinal.valor, cAnios.valor, cInfl.valor]);

  const signoPct = (x: number) => `${x > 0 ? "+" : ""}${fmt.pct(x * 100)}`;
  const signoEur = (x: number) => `${x > 0 ? "+" : ""}${fmt.eur.format(x)}`;
  const claseSigno = (x: number) => (x >= 0 ? "calc-bueno" : "calc-malo");

  const exportar = () => {
    if (!resultado) return;
    const { inicial, final, anios, infl, total, anual, real } = resultado;
    const aniosFmt = fmt.num.format(anios);
    const filasPng: FilaTarjetaPng[] = [
      [t("calc_rentabilidad_tarjeta_total"), signoPct(total), total >= 0],
      ...(infl > 0
        ? [
            [
              t("calc_rentabilidad_tarjeta_real", { inflacion: fmt.pct(infl) }),
              t("calc_rentabilidad_tarjeta_cifra", { anual: signoPct(real) }),
              real >= 0,
            ] as FilaTarjetaPng,
          ]
        : []),
    ];
    exportarTarjetaPng({
      nombre: "rentabilidad-anualizada",
      titulo: t("calc_rentabilidad_nombre"),
      etiqueta: t("calc_rentabilidad_tarjeta_etiqueta", {
        inicial: fmt.eur.format(inicial),
        final: fmt.eur.format(final),
        anios,
        aniosFmt,
      }),
      cifra: t("calc_rentabilidad_tarjeta_cifra", { anual: signoPct(anual) }),
      filas: filasPng,
      pie: t("calc_rentabilidad_tarjeta_pie", {
        inicial: fmt.eur.format(inicial),
        final: fmt.eur.format(final),
        anios,
        aniosFmt,
      }),
      pieMarca: t("calc_tarjeta_pie"),
    });
  };

  return (
    <div className="calc-grid">
      <form className="calc-form-card" noValidate onSubmit={(e) => e.preventDefault()} aria-label={t("calc_form_aria")}>
        <div className="calc-grupo-campos">
          <h2>{t("calc_rentabilidad_grupo_inversion")}</h2>
          <CampoNumerico
            id="inicial"
            etiqueta={t("calc_rentabilidad_campo_inicial")}
            valor={inicialTxt}
            onChange={setInicialTxt}
            unidad="€"
            error={cInicial.error}
            aviso={cInicial.aviso}
          />
          <CampoNumerico
            id="final"
            etiqueta={t("calc_rentabilidad_campo_final")}
            valor={finalTxt}
            onChange={setFinalTxt}
            unidad="€"
            error={cFinal.error}
            aviso={cFinal.aviso}
          />
          <CampoNumerico
            id="anios"
            etiqueta={t("calc_rentabilidad_campo_anios")}
            valor={aniosTxt}
            onChange={setAniosTxt}
            unidad={t("calc_unidad_anios")}
            error={cAnios.error}
            aviso={cAnios.aviso}
          />
        </div>

        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_hipotesis")}</h2>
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
            <p className="calc-etiqueta">{t("calc_rentabilidad_etiqueta")}</p>
            <p className={`calc-cifra-xl ${claseSigno(resultado.anual)}`}>{signoPct(resultado.anual)}</p>
            {resultado.infl > 0 ? (
              <p className="calc-equivale">
                {tRaw.rich("calc_rentabilidad_equivale", {
                  inflacion: fmt.pct(resultado.infl),
                  real: signoPct(resultado.real),
                  b: (chunks) => <b>{chunks}</b>,
                })}
              </p>
            ) : null}
            <dl className="calc-desglose">
              <div>
                <dt>
                  {t("calc_rentabilidad_fila_total", {
                    anios: resultado.anios,
                    aniosFmt: fmt.num.format(resultado.anios),
                  })}
                </dt>
                <dd className={claseSigno(resultado.total)}>{signoPct(resultado.total)}</dd>
              </div>
              <div>
                <dt>{t("calc_rentabilidad_fila_ganancia")}</dt>
                <dd className={claseSigno(resultado.ganancia)}>{signoEur(resultado.ganancia)}</dd>
              </div>
            </dl>
          </>
        )}
      </BloqueResultado>
    </div>
  );
}
