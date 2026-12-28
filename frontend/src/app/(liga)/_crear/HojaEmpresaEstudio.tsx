"use client";

import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { EmpresaElegida } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { porcentajeSimple } from "./frase";

const CRITERIOS = [
  { clave: "negocio", titulo: "builder_fundamentals" },
  { clave: "precio", titulo: "builder_valuation" },
  { clave: "deuda", titulo: "builder_financial_strength" },
  { clave: "pronto", titulo: "builder_near_term_catalyst" },
] as const;

type Props = {
  empresa: EmpresaElegida | undefined;
  sectores: Record<string, string>;
  alCambiar: (ticker: string, nombre: string) => void;
  alCerrar: () => void;
};

/** Hoja de una empresa en la cartera del Estudio: peso, sector, sus notas y cambio. */
export function HojaEmpresaEstudio({ empresa, sectores, alCambiar, alCerrar }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";

  const nombre = empresa?.corto ?? empresa?.nombre ?? empresa?.ticker ?? "";
  const sector = empresa?.sector ? (sectores[empresa.sector] ?? empresa.sector) : t("builder_no_sector");

  return (
    <Hoja abierta={empresa !== undefined} titulo={nombre} cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")} onCerrar={alCerrar}>
      {empresa && (
        <div className="cr-hoja-pad cr-hoja-emp">
          <div className="cr-hoja-lista">
            <div className="cr-hoja-fila">
              <span className="cr-ctrl-muted">{t("app_crear_elige_peso")}</span>
              <span className="cr-ctrl-val num">{porcentajeSimple(empresa.peso, locale)}</span>
            </div>
            <div className="cr-hoja-fila">
              <span className="cr-ctrl-muted">{t("builder_grupo_sectores")}</span>
              <span className="cr-ctrl-val">{sector}</span>
            </div>
          </div>

          {empresa.notas && (
            <div className="cr-emp-notas">
              <h3 className="cr-anadir-grupo-t">{t("app_crear_sus_notas")}</h3>
              {CRITERIOS.filter((c) => empresa.notas?.[c.clave] != null).map((c) => {
                const v = Math.max(0, Math.min(100, Math.round(empresa.notas?.[c.clave] ?? 0)));
                return (
                  <div key={c.clave} className="cr-emp-nota-fila">
                    <span className="cr-emp-nota-num num">{v}</span>
                    <div className="cr-emp-nota-barra-caja">
                      <span className="cr-emp-nota-barra" style={{ width: `${v}%` }} aria-hidden="true" />
                      <span className="cr-emp-nota-etiq">{t(c.titulo)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            className="cr-boton tinte cr-pastilla"
            onClick={() => {
              alCambiar(empresa.ticker, nombre);
              alCerrar();
            }}
          >
            {t("builder_cambiar_por_otra")}
          </button>

          <Link href="/como-funciona" replace className="cr-enlace cr-ayuda-enlace" onClick={alCerrar}>
            {t("app_crear_como_notas")}
          </Link>
        </div>
      )}
    </Hoja>
  );
}
