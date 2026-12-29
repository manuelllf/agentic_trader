"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { cifra } from "./reglaTexto";

type Props = {
  entran: number;
  cumplen: number | null;
  fallo?: boolean;
  textoBoton: string;
  deshabilitado: boolean;
  alAbrirCartera: () => void;
  alPulsarBoton: () => void;
};

/** Barra inferior flotante del Estudio en móvil y tablet: resumen de cartera y botón principal. */
export function BarraInferior({
  entran,
  cumplen,
  fallo = false,
  textoBoton,
  deshabilitado,
  alAbrirCartera,
  alPulsarBoton,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";

  return (
    <div className="cr-dock-estudio" role="region" aria-label={t("builder_dock_aria")}>
      <button
        type="button"
        className="cr-dock-est-resumen"
        aria-label={t("app_crear_dock_sub")}
        onClick={alAbrirCartera}
      >
        <b className="num">
          {cumplen !== null ? (
            t("app_crear_dock_de", { entran, cumplen: cifra(cumplen, locale) })
          ) : fallo ? (
            <span role="alert">{t("app_error_generico")}</span>
          ) : (
            <>
              <span
                className="cr-esq"
                aria-hidden="true"
                style={{ display: "inline-block", width: 72, height: 20, borderRadius: 6, verticalAlign: "middle" }}
              />
              <span className="sr-only" role="status" aria-live="polite">{t("common_cargando")}</span>
            </>
          )}
        </b>
        <small>{t("app_crear_dock_sub")}</small>
      </button>
      <button
        type="button"
        className={`cr-boton cr-pastilla cr-dock-est-btn${textoBoton.length > 11 ? " ancho" : ""}`}
        disabled={deshabilitado}
        onClick={alPulsarBoton}
      >
        {textoBoton}
      </button>
    </div>
  );
}
