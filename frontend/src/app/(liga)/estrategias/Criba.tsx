"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { decimal, diaMes, miles, type Idioma } from "../_portada/formato";
import { CRIBA_NOTAS_EJEMPLO, CRIBA_PASAN_EJEMPLO, CRIBA_TOTAL_EJEMPLO } from "./ejemplos";
import { CLAVES_PESO, type Estilo, valorRegla } from "./estilos";

const OPCIONES_N = [3, 5, 7, 10] as const;

export type DatosCriba = {
  total: number;
  pasan: number;
  /** Día de la foto de las notas; null si la API no lo da. */
  fecha: string | null;
  elegidas: { nombre: string; nota: number }[];
};

/** «De N empresas a 5»: con datos reales de la foto activa o, si faltan, con un ejemplo avisado como tal. */
export function Criba({ estilo, datos, idioma }: { estilo: Estilo; datos: DatosCriba | null; idioma: Idioma }) {
  const t = useTranslations();
  const idLimite = useId();
  const [elegido, setElegido] = useState<number>(5);
  const real = datos !== null;
  const total = datos?.total ?? CRIBA_TOTAL_EJEMPLO;
  const pasan = datos?.pasan ?? CRIBA_PASAN_EJEMPLO[estilo.clave] ?? 0;
  const candidatas = datos?.elegidas
    ?? CRIBA_NOTAS_EJEMPLO.map((nota, i) => ({ nombre: t("estr_criba_empresa_ejemplo", { n: i + 1 }), nota }));
  const n = Math.min(elegido, candidatas.length);
  const visibles = candidatas.slice(0, n);
  const hayDeshabilitadas = real && candidatas.length < OPCIONES_N[OPCIONES_N.length - 1];
  const aviso = n === 3 ? t("portada_criba_aviso_3") : n === 10 ? t("portada_criba_aviso_10") : "";
  const pct = (valor: number) => `${valor}${idioma === "es" ? " %" : "%"}`;
  const anchoFiltro = Math.max((pasan / Math.max(total, 1)) * 100, 2).toFixed(1);
  const anchoCorte = Math.max((n / Math.max(pasan, 1)) * 100, 2).toFixed(1);
  const fecha = datos?.fecha ? diaMes(datos.fecha, idioma) : null;

  return (
    <section className="criba-seccion" aria-labelledby="criba-t">
      <div>
        <div className="cuadro-resultado-cab">
          <h2 id="criba-t">{t("estr_criba_titulo", { total: miles(total, idioma), n })}</h2>
          {!real && <span className="etiqueta-ej">{t("estr_ej_etiqueta")}</span>}
        </div>
        <p className="criba-bajada">{t("estr_criba_bajada")}</p>
        <div className="criba">
          <ol className="criba-pasos">
            <li className="criba-paso">
              <div className="criba-num"><b className="cifra">{miles(total, idioma)}</b><span>{t("portada_criba_empresas")}</span></div>
              <div className="criba-cuerpo">
                <h3>{t("portada_criba_paso1_t")}</h3>
                <p>{fecha ? t("portada_criba_paso1_p", { fecha }) : t("portada_criba_paso1_p_sin_fecha")}</p>
                <div className="criba-barra"><span style={{ width: "100%" }} /></div>
              </div>
            </li>
            <li className="criba-paso">
              <div className="criba-num"><b className="cifra">{miles(pasan, idioma)}</b><span>{t("portada_criba_pasan")}</span></div>
              <div className="criba-cuerpo">
                <h3>{t("portada_criba_paso2_t")}</h3>
                <p>{real ? t("portada_criba_paso2_p", { descartadas: miles(Math.max(total - pasan, 0), idioma) }) : t("portada_criba_paso2_p_sin_datos")}</p>
                <ul className="criba-filas">
                  {estilo.reglas.map((r) => (
                    <li key={r.clave}>
                      <span>{t(`estr_regla_titulo_${r.clave}`)}</span>
                      <b className="cifra">{valorRegla(r, t, idioma)}</b>
                    </li>
                  ))}
                </ul>
                <div className="criba-barra"><span style={{ width: `${anchoFiltro}%` }} /></div>
              </div>
            </li>
            <li className="criba-paso">
              <div className="criba-num"><b className="cifra">{n}</b><span>{t("portada_criba_entran")}</span></div>
              <div className="criba-cuerpo">
                <h3>{t("portada_criba_paso3_t", { n })}</h3>
                <div className="criba-n" role="group" aria-label={t("portada_criba_n_label")}>
                  <span>{t("portada_criba_n_label")}</span>
                  {OPCIONES_N.map((opcion) => {
                    const deshabilitada = real && opcion > candidatas.length;
                    return (
                      <button
                        key={opcion}
                        type="button"
                        aria-pressed={!deshabilitada && n === opcion}
                        aria-disabled={deshabilitada || undefined}
                        aria-describedby={deshabilitada ? idLimite : undefined}
                        onClick={() => { if (!deshabilitada) setElegido(opcion); }}
                      >
                        {opcion}
                      </button>
                    );
                  })}
                </div>
                {hayDeshabilitadas && (
                  <p className="criba-aviso" id={idLimite}>{t("portada_criba_limite_n", { disponibles: candidatas.length })}</p>
                )}
                <p>
                  {real
                    ? t("portada_criba_paso3_p", { pasan: miles(pasan, idioma), n, resto: miles(Math.max(pasan - n, 0), idioma) })
                    : t("portada_criba_paso3_p_sin_datos", { n })}
                </p>
                {aviso && <p className="criba-aviso">{aviso}</p>}
                <ul className="criba-filas criba-pesos">
                  {CLAVES_PESO.map((clave) => (
                    <li key={clave}>
                      <span>{t(`estr_peso_${clave}`)}</span>
                      <b className="cifra">{pct(estilo.pesos[clave] ?? 0)}</b>
                    </li>
                  ))}
                </ul>
                {visibles.length > 0 && (
                  <>
                    <p className="criba-sub">{t("portada_criba_entrarian", { n })}</p>
                    <ol className="cinco">
                      {visibles.map((c, i) => (
                        <li key={`${i}-${c.nombre}`}>
                          <span>{c.nombre}</span>
                          <b className="cifra">{t("portada_criba_nota", { nota: decimal(c.nota, idioma) })}</b>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                <div className="criba-barra"><span style={{ width: `${anchoCorte}%` }} /></div>
              </div>
            </li>
          </ol>
          {(!real || fecha) && (
            <p className="nota">
              {real && fecha
                ? t("portada_criba_nota_real", { fecha, total: miles(total, idioma) })
                : t("estr_criba_nota_ejemplo", { total: miles(total, idioma) })}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
