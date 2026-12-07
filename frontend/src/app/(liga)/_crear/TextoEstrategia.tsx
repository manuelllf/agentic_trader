"use client";

import { Fragment } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale, type Locale } from "@/i18n/locale";
import type { ReglaElegida } from "@/lib/liga/api";
import { fraseRegla, prioridadDe, type ReglaConFrase } from "./frase";

export type PropsTextoEstrategia = {
  reglas: readonly ReglaElegida[];
  catalogo: readonly ReglaConFrase[];
  sectores: Record<string, string>;
  nombres: Record<string, string>;
  pesos: Record<string, number>;
  nEmpresas: number;
  reparto: string;
  maxPorSector: number;
  cadaDia1?: string | null;
  tamano?: "grande" | "normal";
};

function nexo(ultima: string, idioma: Locale): string {
  if (idioma === "en") return " and ";
  return /^(i|hi(?!e))/i.test(ultima) ? " e " : " y ";
}

/** Manifiesto de solo lectura de una estrategia; compartido entre Mías y el resumen de Crear. */
export function TextoEstrategia({
  reglas,
  catalogo,
  sectores,
  nombres,
  pesos,
  nEmpresas,
  reparto,
  maxPorSector,
  cadaDia1,
  tamano = "normal",
}: PropsTextoEstrategia) {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";

  const frases = reglas
    .map((r) => {
      const def = catalogo.find((c) => c.clave === r.clave);
      return def ? fraseRegla(def, r, sectores, nombres, idioma) : null;
    })
    .filter((f): f is string => Boolean(f));

  const prio = prioridadDe(pesos);
  const etiquetaPrio = prio === "equilibrado"
    ? null
    : prio === "negocio"
      ? t("app_crear_elige_negocio").toLowerCase()
      : prio === "precio"
        ? t("app_crear_elige_precio").toLowerCase()
        : prio === "solidez"
          ? t("app_crear_elige_solidez").toLowerCase()
          : t("app_crear_manif_a_medida");

  const igual = reparto === "igual";
  const revisar = cadaDia1 !== "mantener";
  const nTexto = t("app_crear_manif_n_empresas", { count: nEmpresas });
  const prefijoCartera = t("app_crear_manif_cartera", { n: "__N__" }).split("__N__");

  return (
    <div className={tamano === "grande" ? "tx-manif grande" : "tx-manif"}>
      <p className="tx-reglas">
        {t("app_crear_busco_empresas")}{" "}
        {frases.length === 0 ? (
          <b>{t("app_crear_de_todo_tipo")}</b>
        ) : (
          frases.map((f, i) => (
            <Fragment key={`${i}-${f}`}>
              {i > 0 ? (i === frases.length - 1 ? nexo(f, idioma) : ", ") : null}
              <b>{f}</b>
            </Fragment>
          ))
        )}
        .
      </p>

      <p className="tx-cartera">
        {prefijoCartera[0]}
        <b>{nTexto}</b>
        {prefijoCartera[1]}
        {nEmpresas !== 1 && (
          <>
            {" "}
            <b>{t(igual ? "app_crear_manif_mismo_peso" : "app_crear_manif_peso_nota")}</b>
          </>
        )}
        {maxPorSector > 0 && (
          <>
            {", "}
            <b>{t("app_crear_manif_max_sector", { count: maxPorSector })}</b>
          </>
        )}
        .
        {etiquetaPrio && (
          <>
            {" "}
            {t("app_crear_manif_prioridad", { valor: "__P__" }).split("__P__")[0]}
            <b>{etiquetaPrio}</b>
            {t("app_crear_manif_prioridad", { valor: "__P__" }).split("__P__")[1]}
          </>
        )}{" "}
        <b>{t(revisar ? "app_crear_manif_rev_mensual" : "app_crear_manif_sin_rev")}</b>.
      </p>
    </div>
  );
}
