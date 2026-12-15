"use client";

import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { interesCompuesto, valorPresente } from "@/lib/calculos";
import { BloqueResultado } from "../_ui/BloqueResultado";
import { CampoNumerico } from "../_ui/CampoNumerico";
import { ComoSeCalcula } from "../_ui/ComoSeCalcula";
import {
  crearFormateadores,
  formatearEntradaInicial,
  validarCampo,
  type TraductorCalc,
} from "../_ui/formato";
import { exportarTarjetaPng, type FilaTarjetaPng } from "../_ui/tarjetaPng";

export const INICIO_INTERES = {
  capital: 0,
  aporte: 1000,
  tasa: 7,
  anios: 20,
  inflacion: 2.5,
} as const;

export function CalculadoraInteres() {
  const tRaw = useTranslations();
  const t: TraductorCalc = (clave, valores) => tRaw(clave, valores);
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const fmt = useMemo(() => crearFormateadores(idioma), [idioma]);

  const [capitalTxt, setCapitalTxt] = useState(() => formatearEntradaInicial(INICIO_INTERES.capital, idioma));
  const [aporteTxt, setAporteTxt] = useState(() => formatearEntradaInicial(INICIO_INTERES.aporte, idioma));
  const [tasaTxt, setTasaTxt] = useState(() => formatearEntradaInicial(INICIO_INTERES.tasa, idioma));
  const [aniosTxt, setAniosTxt] = useState(() => formatearEntradaInicial(INICIO_INTERES.anios, idioma));
  const [inflTxt, setInflTxt] = useState(() => formatearEntradaInicial(INICIO_INTERES.inflacion, idioma));
  const [seleccion, setSeleccion] = useState<number | null>(null);

  const cCapital = validarCampo(capitalTxt, { min: 0, max: 1e9 }, fmt, t);
  const cAporte = validarCampo(aporteTxt, { min: 0, max: 1e7 }, fmt, t);
  const cTasa = validarCampo(tasaTxt, { min: 0, max: 30 }, fmt, t);
  const cAnios = validarCampo(aniosTxt, { min: 1, max: 50, entero: true }, fmt, t);
  const cInfl = validarCampo(inflTxt, { min: 0, max: 20 }, fmt, t);

  const validos =
    cCapital.valor !== null &&
    cAporte.valor !== null &&
    cTasa.valor !== null &&
    cAnios.valor !== null &&
    cInfl.valor !== null;

  const resultado = useMemo(() => {
    if (!validos) return null;
    const capital = cCapital.valor!;
    const aporte = cAporte.valor!;
    const tasa = cTasa.valor!;
    const anios = cAnios.valor!;
    const infl = cInfl.valor!;
    if (capital === 0 && aporte === 0) return { cero: true as const };
    const r = interesCompuesto({ capital, aporte, tasaAnual: tasa / 100, anios });
    const parte = r.final > 0 ? r.intereses / r.final : 0;
    const hoy = valorPresente(r.final, infl / 100, anios);
    return { cero: false as const, capital, aporte, tasa, anios, infl, r, parte, hoy };
  }, [validos, cCapital.valor, cAporte.valor, cTasa.valor, cAnios.valor, cInfl.valor]);

  const filas = resultado && !resultado.cero ? resultado.r.filas : [];
  const indiceActivo = filas.length
    ? seleccion !== null && seleccion < filas.length
      ? seleccion
      : filas.length - 1
    : 0;
  const filaActiva = filas[indiceActivo] ?? null;
  const maximoBarra = filas.length ? Math.max(filas[filas.length - 1].saldo, 1) : 1;

  const elegirPorX = (ev: PointerEvent<HTMLDivElement>) => {
    if (!filas.length) return;
    const rc = ev.currentTarget.getBoundingClientRect();
    if (rc.width <= 0) return;
    const idx = Math.floor(((ev.clientX - rc.left) / rc.width) * filas.length);
    setSeleccion(Math.max(0, Math.min(filas.length - 1, idx)));
  };

  const moverConTeclado = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (!filas.length) return;
    const pasos: Record<string, number> = {
      ArrowRight: 1,
      ArrowUp: 1,
      ArrowLeft: -1,
      ArrowDown: -1,
      PageUp: 5,
      PageDown: -5,
    };
    const paso = pasos[ev.key];
    if (paso !== undefined) {
      ev.preventDefault();
      setSeleccion(Math.max(0, Math.min(filas.length - 1, indiceActivo + paso)));
    } else if (ev.key === "Home") {
      ev.preventDefault();
      setSeleccion(0);
    } else if (ev.key === "End") {
      ev.preventDefault();
      setSeleccion(filas.length - 1);
    }
  };

  const cambiar = (setter: (v: string) => void) => (v: string) => {
    setSeleccion(null);
    setter(v);
  };

  const exportar = () => {
    if (!resultado || resultado.cero) return;
    const { capital, aporte, tasa, anios, infl, r, parte, hoy } = resultado;
    const filasPng: FilaTarjetaPng[] = [
      [t("calc_interes_fila_aportado"), fmt.eur.format(r.aportado), false],
      [t("calc_interes_fila_intereses"), fmt.eur.format(r.intereses), true],
      infl > 0
        ? [t("calc_interes_tarjeta_equivale", { inflacion: fmt.pct(infl) }), fmt.eur.format(hoy), false]
        : [t("calc_interes_fila_parte"), fmt.pct0.format(parte), false],
    ];
    exportarTarjetaPng({
      nombre: "interes-compuesto",
      titulo: t("calc_interes_nombre"),
      etiqueta: t("calc_interes_etiqueta", { anios }),
      cifra: fmt.eur.format(r.final),
      filas: filasPng,
      pie: t("calc_interes_tarjeta_pie", {
        capital: fmt.eur.format(capital),
        aporte: fmt.eur.format(aporte),
        tasa: fmt.pct(tasa),
        anios,
        inflacion: fmt.pct(infl),
      }),
      pieMarca: t("calc_tarjeta_pie"),
    });
  };

  const parrafosComo = [
    tRaw("calc_interes_como_1"),
    tRaw.rich("calc_interes_como_2", { sup: (chunks) => <sup>{chunks}</sup> }),
    tRaw("calc_interes_como_3"),
    tRaw("calc_interes_como_4"),
  ];

  return (
    <>
      <div className="calc-grid">
        <form className="calc-form-card" noValidate onSubmit={(e) => e.preventDefault()} aria-label={t("calc_form_aria")}>
          <div className="calc-grupo-campos">
            <h2>{t("calc_grupo_ahorro")}</h2>
            <CampoNumerico
              id="capital"
              etiqueta={t("calc_interes_campo_capital")}
              valor={capitalTxt}
              onChange={cambiar(setCapitalTxt)}
              unidad="€"
              error={cCapital.error}
              aviso={cCapital.aviso}
            />
            <CampoNumerico
              id="aporte"
              etiqueta={t("calc_campo_aporte")}
              valor={aporteTxt}
              onChange={cambiar(setAporteTxt)}
              unidad="€"
              error={cAporte.error}
              aviso={cAporte.aviso}
            />
          </div>

          <div className="calc-grupo-campos">
            <h2>{t("calc_grupo_hipotesis")}</h2>
            <CampoNumerico
              id="tasa"
              etiqueta={t("calc_campo_tasa")}
              valor={tasaTxt}
              onChange={cambiar(setTasaTxt)}
              unidad="%"
              error={cTasa.error}
              aviso={cTasa.aviso}
            />
            <CampoNumerico
              id="anios"
              etiqueta={t("calc_interes_campo_anios")}
              valor={aniosTxt}
              onChange={cambiar(setAniosTxt)}
              unidad={t("calc_unidad_anios")}
              error={cAnios.error}
              aviso={cAnios.aviso}
            />
            <CampoNumerico
              id="inflacion"
              etiqueta={t("calc_campo_inflacion")}
              valor={inflTxt}
              onChange={cambiar(setInflTxt)}
              unidad="%"
              error={cInfl.error}
              aviso={cInfl.aviso}
            />
          </div>
        </form>

        <BloqueResultado
          ariaLabel={t("calc_resultado_aria")}
          textoExportar={resultado && !resultado.cero ? t("calc_exportar") : undefined}
          onExportar={resultado && !resultado.cero ? exportar : undefined}
        >
          {!resultado ? (
            <p className="calc-aviso">{t("calc_revisa")}</p>
          ) : resultado.cero ? (
            <p className="calc-aviso">{t("calc_interes_aviso_cero")}</p>
          ) : (
            <>
              <p className="calc-etiqueta">{t("calc_interes_etiqueta", { anios: resultado.anios })}</p>
              <p className="calc-cifra-xl">{fmt.eur.format(resultado.r.final)}</p>
              {resultado.infl > 0 ? (
                <p className="calc-equivale">
                  {t("calc_interes_equivale", {
                    inflacion: fmt.pct(resultado.infl),
                    importe: fmt.eur.format(resultado.hoy),
                  })}
                </p>
              ) : null}
              <dl className="calc-desglose">
                <div>
                  <dt>{t("calc_interes_fila_aportado")}</dt>
                  <dd>{fmt.eur.format(resultado.r.aportado)}</dd>
                </div>
                <div>
                  <dt>{t("calc_interes_fila_intereses")}</dt>
                  <dd className="calc-bueno">{fmt.eur.format(resultado.r.intereses)}</dd>
                </div>
                <div>
                  <dt>{t("calc_interes_fila_parte")}</dt>
                  <dd>{fmt.pct0.format(resultado.parte)}</dd>
                </div>
              </dl>

              {filaActiva ? (
                <>
                  <div className="calc-lectura" aria-live="polite">
                    <b className="calc-l-anio">{t("calc_barras_anio", { n: filaActiva.anio })}</b>
                    <dl>
                      <div>
                        <dt>
                          <i className="b-aportado" aria-hidden="true" />
                          {t("calc_barras_aportado")}
                        </dt>
                        <dd>{fmt.eur.format(filaActiva.aportado)}</dd>
                      </div>
                      <div>
                        <dt>
                          <i className="b-interes" aria-hidden="true" />
                          {t("calc_barras_intereses")}
                        </dt>
                        <dd>{fmt.eur.format(Math.max(filaActiva.saldo - filaActiva.aportado, 0))}</dd>
                      </div>
                      <div>
                        <dt>{t("calc_barras_total")}</dt>
                        <dd>{fmt.eur.format(filaActiva.saldo)}</dd>
                      </div>
                    </dl>
                    {resultado.infl > 0 ? (
                      <p className="calc-l-hoy">
                        {t("calc_barras_hoy", {
                          importe: fmt.eur.format(valorPresente(filaActiva.saldo, resultado.infl / 100, filaActiva.anio)),
                        })}
                      </p>
                    ) : null}
                  </div>

                  <div
                    className="calc-barras-anio"
                    role="slider"
                    tabIndex={0}
                    aria-label={t("calc_barras_aria")}
                    aria-orientation="horizontal"
                    aria-valuemin={1}
                    aria-valuemax={filas.length}
                    aria-valuenow={filaActiva.anio}
                    aria-valuetext={t("calc_barras_resumen", {
                      n: filaActiva.anio,
                      aportado: fmt.eur.format(filaActiva.aportado),
                      intereses: fmt.eur.format(Math.max(filaActiva.saldo - filaActiva.aportado, 0)),
                      total: fmt.eur.format(filaActiva.saldo),
                    })}
                    onPointerMove={elegirPorX}
                    onPointerDown={elegirPorX}
                    onKeyDown={moverConTeclado}
                  >
                    {filas.map((f, idx) => (
                      <div key={f.anio} className={`calc-barra-anio${idx === indiceActivo ? " sel" : ""}`} aria-hidden="true">
                        <span className="b-aportado" style={{ height: `${((f.aportado / maximoBarra) * 100).toFixed(1)}%` }} />
                        <span
                          className="b-interes"
                          style={{ height: `${((Math.max(f.saldo - f.aportado, 0) / maximoBarra) * 100).toFixed(1)}%` }}
                        />
                      </div>
                    ))}
                  </div>

                  <p className="calc-leyenda-barras">
                    <i className="b-aportado" aria-hidden="true" />
                    {t("calc_barras_aportado")}
                    <i className="b-interes" aria-hidden="true" />
                    {t("calc_barras_intereses")}
                    <span className="calc-pista-barras">{t("calc_barras_pista")}</span>
                  </p>
                </>
              ) : null}
            </>
          )}
        </BloqueResultado>
      </div>

      <ComoSeCalcula
        titulo={t("calc_como_titulo")}
        textoVer={t("calc_ver")}
        textoOcultar={t("calc_ocultar")}
        parrafos={parrafosComo}
      >
        {filas.length > 0 ? (
          <div className="calc-tabla-wrap">
            <table className="calc-tabla">
              <thead>
                <tr>
                  <th>{t("calc_tabla_anio")}</th>
                  <th>{t("calc_tabla_aportado")}</th>
                  <th>{t("calc_tabla_saldo")}</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.anio}>
                    <td>{f.anio}</td>
                    <td>{fmt.eur.format(f.aportado)}</td>
                    <td>{fmt.eur.format(f.saldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </ComoSeCalcula>
    </>
  );
}
