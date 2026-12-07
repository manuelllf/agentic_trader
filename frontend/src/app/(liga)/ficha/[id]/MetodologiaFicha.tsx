"use client";

// Metodología de la ficha como en la app: manifiesto, reglas, barras de pesos y tabla plana de cartera.

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { Catalogo, Ficha, Receta } from "@/lib/liga/api";
import { PREGUNTA_VISIBLE } from "@/lib/liga/funciones";
import { TextoEstrategia } from "../../_crear/TextoEstrategia";
import { valorRegla } from "../../_crear/reglaTexto";

type RecetaExt = Receta & { nombres?: Record<string, string> };

const ETIQUETA_PESO: Record<string, string> = {
  negocio: "app_ficha_nota_negocio",
  precio: "app_ficha_nota_precio",
  deuda: "app_ficha_nota_deuda",
  pronto: "app_ficha_nota_pronto",
  pregunta: "strategies_weight_question",
};

type Props = {
  ficha: Ficha;
  catalogo: Catalogo | null;
  puedeCopiar: boolean;
  ocupado: boolean;
  onCopiar: () => void;
};

/** Estado privado o vacío de pestaña: titular y frase a la izquierda, sin icono decorativo. */
export function BloquePrivado({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="fi-privado">
      <h2 className="fi-h2">{titulo}</h2>
      <p>{texto}</p>
    </div>
  );
}

export function MetodologiaFicha({ ficha, catalogo, puedeCopiar, ocupado, onCopiar }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const casa = ficha.casa_metodologia;

  if (casa) {
    return (
      <div className="fi-metodo">
        <p className="fi-frase-casa">{casa.resumen}</p>
        {casa.pasos.length > 0 ? (
          <ol className="fi-pasos">
            {casa.pasos.map((p, i) => (
              <li className={`fi-paso-item${i > 0 ? " sep" : ""}`} key={p.titulo}>
                <span className="fi-paso-num num">{i + 1}</span>
                <div className="fi-paso-txt">
                  <b>{p.titulo}</b>
                  {p.texto && <p>{p.texto}</p>}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="fi-pie">{t("ficha_pasos_privados")}</p>
        )}
      </div>
    );
  }

  const receta = (ficha.receta ?? null) as RecetaExt | null;
  if (!receta) {
    return <BloquePrivado titulo={t("app_ficha_privada_metodo_t")} texto={t("app_ficha_privada_d")} />;
  }

  const pesos = Object.entries(receta.pesos).filter(([k, v]) => v > 0 && (k !== "pregunta" || PREGUNTA_VISIBLE));
  const totalPesos = pesos.reduce((a, [, b]) => a + b, 0) || 1;
  const cadaMes = ficha.cada_dia_1;
  const sinSector = Number(receta.max_por_sector) === 0;
  const nombres = receta.nombres ?? {};

  const filasCartera: { clave: string; etiqueta: string; valor: string }[] = [
    { clave: "n", etiqueta: t("ficha_empresas"), valor: t("ficha_hasta", { count: receta.n_empresas }) },
    {
      clave: "rep",
      etiqueta: t("ficha_reparto"),
      valor: receta.reparto === "igual" ? t("strategies_equal_weights") : t("strategies_score_weights"),
    },
    {
      clave: "sec",
      etiqueta: t("ficha_por_sector"),
      valor: sinSector ? t("ficha_sin_limite") : t("ficha_max_sector", { count: receta.max_por_sector }),
    },
    ...(cadaMes
      ? [{ clave: "mes", etiqueta: t("ficha_cada_mes"), valor: cadaMes === "mantener" ? t("ficha_se_mantiene") : t("ficha_se_revisa") }]
      : []),
    ...(receta.excluidas.length > 0
      ? [{ clave: "exc", etiqueta: t("app_ficha_quitadas_por_ti"), valor: receta.excluidas.map((tk) => nombres[tk] ?? tk).join(", ") }]
      : []),
  ];

  return (
    <div className="fi-metodo">
      {catalogo && (
        <div className="fi-manifiesto">
          <TextoEstrategia
            reglas={receta.reglas}
            catalogo={catalogo.reglas}
            sectores={catalogo.sectores}
            nombres={nombres}
            pesos={receta.pesos}
            nEmpresas={receta.n_empresas}
            reparto={receta.reparto}
            maxPorSector={receta.max_por_sector}
            cadaDia1={cadaMes}
            tamano="normal"
          />
        </div>
      )}

      <section className="fi-sec">
        <h2 className="fi-h2">{t("app_ficha_reglas_h")}</h2>
        {receta.reglas.length === 0 ? (
          <p className="fi-sub-vacio">{t("app_ficha_sin_filtros")}</p>
        ) : (
          <ul className="fi-lista-plana">
            {receta.reglas.map((r, i) => {
              const def = catalogo?.reglas.find((d) => d.clave === r.clave);
              const valor = catalogo && def && def.parametros.length > 0
                ? valorRegla(def, r, catalogo.sectores, t, locale)
                : undefined;
              return (
                <li className="fi-plana sep" key={`${r.clave}-${i}`}>
                  <span className="fi-plana-titulo">{def?.titulo ?? r.clave}</span>
                  {valor && <span className="fi-plana-valor num">{valor}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {pesos.length > 0 && (
        <section className="fi-sec">
          <h2 className="fi-h2">{t("app_ficha_que_pesa_h")}</h2>
          <div className="fi-barras">
            {pesos.map(([k, v]) => {
              const pct = Math.round((v * 100) / totalPesos);
              const ancho = Math.min(100, Math.round(pct * 1.6));
              return (
                <div className="fi-barra-fila" key={k}>
                  <b className="fi-barra-num num">{pct}{"\u00A0"}%</b>
                  <div className="fi-barra-pista">
                    <span className="fi-barra-relleno" style={{ width: `${ancho}%` }} aria-hidden="true" />
                    <span className="fi-barra-txt">{ETIQUETA_PESO[k] ? t(ETIQUETA_PESO[k]) : k}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {PREGUNTA_VISIBLE && receta.pregunta && (
        <section className="fi-sec">
          <h2 className="fi-h2">{t("strategies_ai_question")}</h2>
          <p className="fi-sub-vacio">«{receta.pregunta}»</p>
        </section>
      )}

      <section className="fi-sec">
        <h2 className="fi-h2">{t("app_ficha_cartera_h")}</h2>
        <ul className="fi-lista-plana">
          {filasCartera.map((fila) => (
            <li className="fi-plana sep" key={fila.clave}>
              <span className="fi-plana-titulo">{fila.etiqueta}</span>
              <span className="fi-plana-valor num">{fila.valor}</span>
            </li>
          ))}
        </ul>
        <p className="fi-pie">{t("ficha_revision_pie")}</p>
      </section>

      {puedeCopiar && (
        <button type="button" className="fi-boton neu" disabled={ocupado} onClick={onCopiar}>
          {t("strategies_copy_adjust")}
        </button>
      )}
      {!ficha.casa && <p className="fi-pie">{t("strategies_user_strategy_disclaimer")}</p>}
    </div>
  );
}
