"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { normalizeLocale } from "@/i18n/locale";
import type { Catalogo, EstiloCatalogo, Mercado } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { slugDeEstilo } from "../estrategias/estilos";
import { cifra, valorRegla } from "./reglaTexto";

type Props = {
  estilo: EstiloCatalogo | undefined;
  catalogo: Catalogo;
  mercado: Mercado | null;
  alEmpezar: (estilo: EstiloCatalogo) => void;
  alCerrar: () => void;
};

/** Hoja didáctica de un estilo: cuántas pasan hoy, reglas, qué mira y qué suele costar. */
export function HojaEstilo({ estilo, catalogo, mercado, alEmpezar, alCerrar }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const pasan = estilo ? mercado?.estilos[estilo.clave]?.pasan : undefined;
  const total = mercado?.n ?? 0;

  return (
    <Hoja
      abierta={estilo !== undefined}
      titulo={estilo ? t(`builder_style_${estilo.clave}_titulo`) : ""}
      cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")}
      onCerrar={alCerrar}
    >
      {estilo && (
        <div className="cr-hoja-pad cr-hoja-estilo">
          {pasan !== undefined && (
            <div className="cr-estilo-cifra">
              <span className="cr-estilo-cifra-n num">{cifra(pasan, locale)}</span>
              <span className="cr-estilo-cifra-sub">
                {t("app_crear_estilo_pasan_de", { total: cifra(total, locale) })}
              </span>
            </div>
          )}

          <div className="cr-hoja-lista">
            {estilo.reglas.map((r) => {
              const def = catalogo.reglas.find((c) => c.clave === r.clave);
              if (!def) return null;
              return (
                <div className="cr-hoja-fila" key={r.clave}>
                  <span className="cr-hoja-fila-t">{def.titulo}</span>
                  <span className="cr-hoja-fila-v num">
                    {valorRegla(def, r, catalogo.sectores, t, locale)}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="cr-estilo-notas">
            <p>
              <b>{t("app_crear_se_fija_en")} </b>
              {t(`builder_style_${estilo.clave}_mira`)}
            </p>
            <p>
              <b>{t("app_crear_suele_costar")} </b>
              {t(`builder_style_${estilo.clave}_cuesta`)}
            </p>
          </div>

          <button
            type="button"
            className="cr-boton cr-pastilla"
            onClick={() => {
              alEmpezar(estilo);
              alCerrar();
            }}
          >
            {t("app_crear_empezar")}
          </button>

          <Link className="cr-ver-estilo" href={`/estrategias/${slugDeEstilo(estilo.clave)}`} replace>
            {t("app_crear_ver_estilo")}
          </Link>
        </div>
      )}
    </Hoja>
  );
}
