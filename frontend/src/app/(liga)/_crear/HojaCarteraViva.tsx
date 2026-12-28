"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { EmpresaElegida, PreviewSeleccion } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { numeroSimple } from "./frase";

type Props = {
  abierta: boolean;
  previa: PreviewSeleccion | null;
  sectores: Record<string, string>;
  nEmpresas: number;
  alAbrirEmpresa: (empresa: EmpresaElegida) => void;
  alCerrar: () => void;
};

/** Hoja «Tu cartera hoy» abierta desde la barra inferior del Estudio. */
export function HojaCarteraViva({ abierta, previa, sectores, nEmpresas, alAbrirEmpresa, alCerrar }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const elegidas = previa?.elegidas ?? [];
  const huecos = elegidas.length > 0 ? Math.max(0, nEmpresas - elegidas.length) : 0;

  return (
    <Hoja abierta={abierta} titulo={t("app_crear_dock_sub")} cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")} onCerrar={alCerrar}>
      <div className="cr-hoja-pad cr-hoja-cartera">
        {elegidas.length === 0 ? (
          <p className="cr-hoy-vacio">{t("builder_cartera_viva_vacia")}</p>
        ) : (
          <div className="cr-hoja-lista">
            {elegidas.map((e) => {
              const nombre = e.corto ?? e.nombre ?? e.ticker;
              const sector = e.sector ? (sectores[e.sector] ?? e.sector) : t("builder_no_sector");
              const sub = e.nota != null ? t("app_crear_nota_de", { sector, nota: Math.round(e.nota) }) : sector;
              const pesoTxt = `${numeroSimple(Number(e.peso.toFixed(1)), locale)}${locale === "en" ? "%" : "\u00A0%"}`;
              return (
                <button
                  key={e.ticker}
                  type="button"
                  className="cr-hoja-cartera-fila"
                  onClick={() => {
                    alCerrar();
                    setTimeout(() => alAbrirEmpresa(e), 0);
                  }}
                >
                  <span className="cr-hoy-info">
                    <b>{nombre}</b>
                    <small>{sub}</small>
                  </span>
                  <span className="cr-hoy-peso num">{pesoTxt}</span>
                </button>
              );
            })}
          </div>
        )}

        {huecos > 0 && (
          <p className="cr-hoja-regla-sub">{t("app_crear_huecos_en_caja", { count: huecos })}</p>
        )}

        <p className="cr-mini">{t("app_crear_cartera_pie")}</p>
      </div>
    </Hoja>
  );
}
