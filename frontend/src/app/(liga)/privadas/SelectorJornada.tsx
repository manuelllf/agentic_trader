"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { signo } from "@vennett/liga-dominio";

type Props = {
  numero: number;
  total: number;
  enCurso: boolean;
  sp: number | null;
  puedeAnterior: boolean;
  puedeSiguiente: boolean;
  alAnterior: () => void;
  alSiguiente: () => void;
};

/** Barra de flechas para navegar por jornadas sin romper el gesto horizontal entre ligas. */
export function SelectorJornada({
  numero,
  total,
  enCurso,
  sp,
  puedeAnterior,
  puedeSiguiente,
  alAnterior,
  alSiguiente,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const estadoTexto = enCurso
    ? t("app_liga_privadas_estado_curso")
    : t("app_liga_privadas_estado_cerrada");
  const subtitulo = sp !== null
    ? t("app_liga_privadas_jornada_sub_sp", { estado: estadoTexto, sp: signo(sp, 1, locale) })
    : estadoTexto;

  return (
    <div className="pv-jornada">
      <button
        type="button"
        className="pv-jornada-btn"
        aria-label={t("app_liga_privadas_jornada_anterior")}
        disabled={!puedeAnterior}
        onClick={alAnterior}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 6l-6 6 6 6" />
        </svg>
      </button>
      <div className="pv-jornada-centro">
        <p className="pv-jornada-titulo num">{t("league_jornada_de", { round: numero, total })}</p>
        <p className="pv-jornada-sub num">{subtitulo}</p>
      </div>
      <button
        type="button"
        className="pv-jornada-btn"
        aria-label={t("app_liga_privadas_jornada_siguiente")}
        disabled={!puedeSiguiente}
        onClick={alSiguiente}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </button>
    </div>
  );
}
