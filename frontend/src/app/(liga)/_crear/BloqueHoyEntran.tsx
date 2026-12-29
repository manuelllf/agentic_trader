"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { EmpresaElegida, PreviewSeleccion } from "@/lib/liga/api";
import { vistaListaHoy } from "./cartera";
import { porcentajeSimple } from "./frase";

const CRITERIO_CORTO: Record<string, string> = {
  negocio: "builder_nota_corta_negocio",
  precio: "builder_nota_corta_precio",
  deuda: "builder_nota_corta_deuda",
  pronto: "builder_nota_corta_pronto",
};

function mejorCriterio(e: EmpresaElegida): string | null {
  if (e.mejor && CRITERIO_CORTO[e.mejor]) return CRITERIO_CORTO[e.mejor]!;
  if (!e.notas) return null;
  let top: [string, number] | null = null;
  for (const [k, v] of Object.entries(e.notas)) {
    if (v != null && CRITERIO_CORTO[k] && (!top || v > top[1])) top = [k, v];
  }
  return top ? (CRITERIO_CORTO[top[0]] ?? null) : null;
}

type Props = {
  previa: PreviewSeleccion | null;
  fallo?: boolean;
  nEmpresas: number;
  sectores: Record<string, string>;
  excluidas: string[];
  nombres: Record<string, string>;
  alAbrirEmpresa: (empresa: EmpresaElegida) => void;
  alExcluir: (ticker: string, nombre: string) => void;
  alRecuperar: (ticker: string) => void;
};

/** Bloques «Hoy entran», huecos en caja, aviso de concentración y «Quitadas por ti». */
export function BloqueHoyEntran({
  previa,
  fallo = false,
  nEmpresas,
  sectores,
  excluidas,
  nombres,
  alAbrirEmpresa,
  alExcluir,
  alRecuperar,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const vista = vistaListaHoy(previa, fallo);
  const elegidas = previa?.elegidas ?? [];
  const huecos = elegidas.length > 0 ? Math.max(0, nEmpresas - elegidas.length) : 0;

  const avisoConc = previa?.avisos?.find((a) => a.codigo === "concentracion");
  let textoConc: string | null = null;
  if (avisoConc && avisoConc.pct && avisoConc.sector) {
    const secNombre = (sectores[avisoConc.sector] ?? avisoConc.sector).toLowerCase();
    textoConc = t("app_crear_concentracion", { pct: porcentajeSimple(avisoConc.pct, locale), sector: secNombre });
  } else if (elegidas.length > 0) {
    const porSector: Record<string, number> = {};
    for (const e of elegidas) {
      if (e.sector) porSector[e.sector] = (porSector[e.sector] ?? 0) + Number(e.peso ?? 0);
    }
    const top = Object.entries(porSector).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] > 45) {
      const secNombre = (sectores[top[0]] ?? top[0]).toLowerCase();
      textoConc = t("app_crear_concentracion", { pct: porcentajeSimple(top[1], locale), sector: secNombre });
    }
  }

  return (
    <section className="cr-hoy" aria-label={t("app_crear_hoy_entran")}>
      <h2 className="cr-h2">{t("app_crear_hoy_entran")}</h2>

      {vista === "datos" && elegidas.length === 0 ? (
        <p className="cr-hoy-vacio">{t("app_crear_ninguna_afloja")}</p>
      ) : vista === "datos" ? (
        <ul className="cr-hoy-lista">
          {elegidas.map((e) => {
            const nombre = e.corto ?? e.nombre ?? e.ticker;
            const sector = e.sector ? (sectores[e.sector] ?? e.sector) : t("builder_no_sector");
            const destaca = mejorCriterio(e);
            const sub = destaca ? t("app_crear_destaca_en", { sector, criterio: t(destaca) }) : sector;
            return (
              <li key={e.ticker} className="cr-hoy-fila">
                <button
                  type="button"
                  className="cr-hoy-info"
                  onClick={() => alAbrirEmpresa(e)}
                >
                  <b>{nombre}</b>
                  <small>{sub}</small>
                </button>
                <span className="cr-hoy-peso num">{porcentajeSimple(e.peso, locale)}</span>
                <button
                  type="button"
                  className="cr-hoy-cambiar"
                  aria-label={`${t("app_crear_cambiar")} ${nombre}`}
                  onClick={() => alExcluir(e.ticker, nombre)}
                >
                  {t("app_crear_cambiar")}
                </button>
              </li>
            );
          })}

          {huecos > 0 && (
            <li className="cr-hoy-fila cr-hoy-huecos">
              <span>{t("app_crear_huecos_en_caja", { count: huecos })}</span>
            </li>
          )}
        </ul>
      ) : vista === "error" ? (
        <p className="cr-hoy-vacio" role="alert" style={{ color: "var(--bad)" }}>
          {t("app_error_generico")}
        </p>
      ) : (
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("common_cargando")}</span>
          <span
            className="cr-esq"
            aria-hidden="true"
            style={{ width: "100%", height: 58, borderRadius: 16, marginTop: 6 }}
          />
        </div>
      )}

      {textoConc && <p className="cr-hoy-conc">{textoConc}</p>}

      {excluidas.length > 0 && (
        <div className="cr-quitadas">
          <h3 className="cr-h2">{t("app_crear_quitadas_por_ti")}</h3>
          <ul className="cr-hoy-lista">
            {excluidas.map((ticker) => (
              <li key={ticker} className="cr-quitada-fila">
                <span className="cr-quitada-nombre">{nombres[ticker] ?? ticker}</span>
                <button
                  type="button"
                  className="cr-hoy-cambiar"
                  onClick={() => alRecuperar(ticker)}
                >
                  {t("app_crear_recuperar")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
