"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { comisionesFondos, valorPresente } from "@/lib/calculos";
import { BloqueResultado } from "../_ui/BloqueResultado";
import { CampoNumerico } from "../_ui/CampoNumerico";
import {
  crearFormateadores,
  formatearEntradaInicial,
  validarCampo,
  type TraductorCalc,
} from "../_ui/formato";
import { exportarTarjetaPng, type FilaTarjetaPng } from "../_ui/tarjetaPng";

export const INICIO_COMISIONES = {
  capital: 0,
  aporte: 500,
  tasa: 7,
  anios: 25,
  inflacion: 2.5,
  comA: 1.5,
  comB: 0.2,
} as const;

export function CalculadoraComisiones() {
  const tRaw = useTranslations();
  const t: TraductorCalc = (clave, valores) => tRaw(clave, valores);
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const fmt = useMemo(() => crearFormateadores(idioma), [idioma]);

  const [capitalTxt, setCapitalTxt] = useState(() => formatearEntradaInicial(INICIO_COMISIONES.capital, idioma));
  const [aporteTxt, setAporteTxt] = useState(() => formatearEntradaInicial(INICIO_COMISIONES.aporte, idioma));
  const [tasaTxt, setTasaTxt] = useState(() => formatearEntradaInicial(INICIO_COMISIONES.tasa, idioma));
  const [aniosTxt, setAniosTxt] = useState(() => formatearEntradaInicial(INICIO_COMISIONES.anios, idioma));
  const [inflTxt, setInflTxt] = useState(() => formatearEntradaInicial(INICIO_COMISIONES.inflacion, idioma));
  const [comATxt, setComATxt] = useState(() => formatearEntradaInicial(INICIO_COMISIONES.comA, idioma));
  const [comBTxt, setComBTxt] = useState(() => formatearEntradaInicial(INICIO_COMISIONES.comB, idioma));

  const cCapital = validarCampo(capitalTxt, { min: 0, max: 1e9 }, fmt, t);
  const cAporte = validarCampo(aporteTxt, { min: 0, max: 1e7 }, fmt, t);
  const cTasa = validarCampo(tasaTxt, { min: 0, max: 30 }, fmt, t);
  const cAnios = validarCampo(aniosTxt, { min: 1, max: 50, entero: true }, fmt, t);
  const cInfl = validarCampo(inflTxt, { min: 0, max: 20 }, fmt, t);
  const cComA = validarCampo(comATxt, { min: 0, max: 10 }, fmt, t);
  const cComB = validarCampo(comBTxt, { min: 0, max: 10 }, fmt, t);

  const validos =
    cCapital.valor !== null &&
    cAporte.valor !== null &&
    cTasa.valor !== null &&
    cAnios.valor !== null &&
    cInfl.valor !== null &&
    cComA.valor !== null &&
    cComB.valor !== null;

  const resultado = useMemo(() => {
    if (!validos) return null;
    const capital = cCapital.valor!;
    const aporte = cAporte.valor!;
    const tasa = cTasa.valor!;
    const anios = cAnios.valor!;
    const infl = cInfl.valor!;
    const comA = cComA.valor!;
    const comB = cComB.valor!;
    if (capital === 0 && aporte === 0) return { estado: "cero" as const };
    if (comA > tasa || comB > tasa) return { estado: "comision_mayor" as const };
    const r = comisionesFondos({
      capital,
      aporte,
      tasaAnual: tasa / 100,
      anios,
      comisionA: comA / 100,
      comisionB: comB / 100,
    });
    const hoy = valorPresente(r.coste, infl / 100, anios);
    return { estado: "ok" as const, capital, aporte, tasa, anios, infl, comA, comB, r, hoy };
  }, [validos, cCapital.valor, cAporte.valor, cTasa.valor, cAnios.valor, cInfl.valor, cComA.valor, cComB.valor]);

  const exportar = () => {
    if (!resultado || resultado.estado !== "ok") return;
    const { capital, aporte, tasa, anios, infl, comA, comB, r, hoy } = resultado;
    const signo = r.coste >= 0;
    const filasPng: FilaTarjetaPng[] = [
      [t("calc_comisiones_tarjeta_fondo_a", { comision: fmt.pct(comA) }), fmt.eur.format(r.fondoA.final), false],
      [t("calc_comisiones_tarjeta_fondo_b", { comision: fmt.pct(comB) }), fmt.eur.format(r.fondoB.final), false],
      ...(infl > 0
        ? [
            [
              t("calc_comisiones_tarjeta_equivale", { inflacion: fmt.pct(infl) }),
              fmt.eur.format(Math.abs(hoy)),
              false,
            ] as FilaTarjetaPng,
          ]
        : []),
    ];
    exportarTarjetaPng({
      nombre: "comisiones",
      titulo: t("calc_comisiones_nombre"),
      etiqueta: t(
        signo ? "calc_comisiones_tarjeta_etiqueta_coste" : "calc_comisiones_tarjeta_etiqueta_ganancia",
        { anios },
      ),
      cifra: fmt.eur.format(Math.abs(r.coste)),
      filas: filasPng,
      pie: t("calc_comisiones_tarjeta_pie", {
        capital: fmt.eur.format(capital),
        aporte: fmt.eur.format(aporte),
        tasa: fmt.pct(tasa),
        anios,
      }),
      pieMarca: t("calc_tarjeta_pie"),
    });
  };

  const listo = resultado?.estado === "ok";

  return (
    <div className="calc-grid">
      <form className="calc-form-card" noValidate onSubmit={(e) => e.preventDefault()} aria-label={t("calc_form_aria")}>
        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_ahorro")}</h2>
          <CampoNumerico
            id="capital"
            etiqueta={t("calc_interes_campo_capital")}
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
        </div>

        <div className="calc-grupo-campos">
          <h2>{t("calc_grupo_hipotesis")}</h2>
          <CampoNumerico
            id="tasa"
            etiqueta={t("calc_comisiones_campo_tasa")}
            valor={tasaTxt}
            onChange={setTasaTxt}
            unidad="%"
            error={cTasa.error}
            aviso={cTasa.aviso}
          />
          <CampoNumerico
            id="anios"
            etiqueta={t("calc_interes_campo_anios")}
            valor={aniosTxt}
            onChange={setAniosTxt}
            unidad={t("calc_unidad_anios")}
            error={cAnios.error}
            aviso={cAnios.aviso}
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

        <div className="calc-grupo-campos">
          <h2>{t("calc_comisiones_grupo_comisiones")}</h2>
          <CampoNumerico
            id="comA"
            etiqueta={t("calc_comisiones_campo_com_a")}
            valor={comATxt}
            onChange={setComATxt}
            unidad="%"
            error={cComA.error}
            aviso={cComA.aviso}
          />
          <CampoNumerico
            id="comB"
            etiqueta={t("calc_comisiones_campo_com_b")}
            valor={comBTxt}
            onChange={setComBTxt}
            unidad="%"
            error={cComB.error}
            aviso={cComB.aviso}
          />
        </div>
      </form>

      <BloqueResultado
        ariaLabel={t("calc_resultado_aria")}
        textoExportar={listo ? t("calc_exportar") : undefined}
        onExportar={listo ? exportar : undefined}
      >
        {!resultado ? (
          <p className="calc-aviso">{t("calc_revisa")}</p>
        ) : resultado.estado === "cero" ? (
          <p className="calc-aviso">{t("calc_interes_aviso_cero")}</p>
        ) : resultado.estado === "comision_mayor" ? (
          <p className="calc-aviso">{t("calc_comisiones_aviso_mayor")}</p>
        ) : (
          <>
            <p className="calc-etiqueta">
              {resultado.r.coste >= 0
                ? t("calc_comisiones_etiqueta_coste")
                : t("calc_comisiones_etiqueta_ganancia")}
            </p>
            <p className="calc-cifra-xl">{fmt.eur.format(Math.abs(resultado.r.coste))}</p>
            {resultado.infl > 0 ? (
              <p className="calc-equivale">
                {tRaw.rich("calc_comisiones_equivale", {
                  inflacion: fmt.pct(resultado.infl),
                  importe: fmt.eur.format(Math.abs(resultado.hoy)),
                  b: (chunks) => <b>{chunks}</b>,
                })}
              </p>
            ) : null}
            <dl className="calc-desglose">
              <div>
                <dt>{t("calc_comisiones_fila_fondo_a", { comision: fmt.pct(resultado.comA) })}</dt>
                <dd>{fmt.eur.format(resultado.r.fondoA.final)}</dd>
              </div>
              <div>
                <dt>{t("calc_comisiones_fila_fondo_b", { comision: fmt.pct(resultado.comB) })}</dt>
                <dd>{fmt.eur.format(resultado.r.fondoB.final)}</dd>
              </div>
              <div>
                <dt>{t("calc_comisiones_fila_aportado")}</dt>
                <dd>{fmt.eur.format(resultado.r.fondoA.aportado)}</dd>
              </div>
            </dl>
          </>
        )}
      </BloqueResultado>
    </div>
  );
}
