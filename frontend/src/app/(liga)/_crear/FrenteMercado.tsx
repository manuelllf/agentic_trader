"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { PerfilCartera } from "@/lib/liga/api";
import { cifraFija, porcentajeSimple } from "./frase";
import { cifra } from "./reglaTexto";

const METRICAS = ["per", "margen_operativo", "crecimiento", "dividendo_medio", "beta"] as const;

type Props = {
  perfil: PerfilCartera | null | undefined;
  sectores: Record<string, string>;
};

/** Comparativa «Frente al mercado» en superficie tonal, fiel a la app. */
export function FrenteMercado({ perfil, sectores }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  if (!perfil) return null;

  function formato(valor: string | number | null | undefined, clave: string) {
    // Un PER desconocido se dice tal cual, no en blanco ni como 0,0x.
    if (clave === "per" && (valor === null || valor === undefined || valor === "")) {
      return locale === "en" ? "n/a" : "n/d";
    }
    if (valor === null || valor === undefined || valor === "") return "";
    const n = Number(valor);
    if (Number.isNaN(n)) return "";
    if (clave === "per" && n > 0 && n < 1) return locale === "en" ? "n/a" : "n/d";
    if (clave === "per") return cifra(Number(n.toFixed(1)), locale);
    if (clave === "beta") return cifraFija(n, 2, locale);
    return porcentajeSimple(n, locale);
  }

  return (
    <section className="cr-frente" aria-label={t("app_crear_frente_mercado")}>
      <h2 className="cr-h2">{t("app_crear_frente_mercado")}</h2>
      <div className="cr-frente-tarjeta">
        <div className="cr-frente-cab">
          <span />
          <span className="cr-frente-col">{t("app_crear_tu_cartera")}</span>
          <span className="cr-frente-col">{t("app_crear_mercado")}</span>
        </div>
        {METRICAS.map((k) => (
          <div key={k} className="cr-frente-fila">
            <span className="cr-frente-etiqueta">{t(`builder_cartera_${k}`)}</span>
            <span className="cr-frente-col propio num">{formato(perfil.cartera[k], k)}</span>
            <span className="cr-frente-col num">{formato(perfil.mercado[k], k)}</span>
          </div>
        ))}
        {perfil.sectores?.filter((x) => x.peso > 0).map((s) => (
          <div key={s.sector ?? "sin"} className="cr-frente-fila">
            <span className="cr-frente-etiqueta">
              {s.sector ? (sectores[s.sector] ?? s.sector) : t("builder_no_sector")}
            </span>
            <span className="cr-frente-riel" aria-hidden="true">
              <span className="cr-frente-barra" style={{ width: `${Math.min(100, Math.max(0, s.peso))}%` }} />
              <i className="cr-frente-marca" style={{ left: `${Math.min(100, Math.max(0, s.cuota_mercado))}%` }} />
            </span>
            <span className="cr-frente-col propio num">{porcentajeSimple(s.peso, locale)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
