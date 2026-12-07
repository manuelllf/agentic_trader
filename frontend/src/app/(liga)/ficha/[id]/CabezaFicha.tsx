"use client";

// Cabeza de la ficha como PantallaFicha de la app: escudo 58, nombre, cifra horizontal y diferencia frente al S&P.

import { useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { Escudo, escudoCasa } from "../../_ui";
import { useTituloEnCabecera } from "../../_ui/useTituloEnCabecera";
import { claseDe } from "../../liga/ListaRanking";
import type { Ficha } from "@/lib/liga/api";
import { porcentaje, signo } from "@vennett/liga-dominio";

export function CabezaFicha({ ficha }: { ficha: Ficha }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const titulo = useRef<HTMLHeadingElement>(null);
  useTituloEnCabecera(titulo);

  const subtitulo = ficha.casa ? t("ficha_de_la_casa")
    : ficha.es_dueno ? t("strategies_yours")
      : ficha.autor ? t("strategies_by_author", { author: ficha.autor })
        : t("strategies_retired");

  const mercado = ficha.mercado ?? null;
  const cerrada = [...ficha.jornadas].reverse().find((j) => j.rentabilidad != null) ?? null;

  let cifra: { etiqueta: string; valor: number; dif: number | null } | null = null;
  if (mercado?.rentabilidad != null && mercado.sp500 != null) {
    const val = Number(mercado.rentabilidad);
    const dif = mercado.diferencia != null ? Number(mercado.diferencia) : val - Number(mercado.sp500);
    cifra = {
      etiqueta: mercado.en_vivo ? t("app_ficha_esta_semana") : t("app_ficha_semana_cerrada"),
      valor: val,
      dif,
    };
  } else if (cerrada && cerrada.rentabilidad != null) {
    const val = Number(cerrada.rentabilidad);
    cifra = {
      etiqueta: t("app_ficha_semana_cerrada"),
      valor: val,
      dif: cerrada.sp500 != null ? val - Number(cerrada.sp500) : null,
    };
  }

  const clase = claseDe(cifra?.dif ?? null);

  return (
    <div className="fi-cabeza-bloque">
      <div className="fi-cabeza">
        <Escudo
          valor={ficha.casa ? escudoCasa(ficha.casa) : ficha.escudo}
          casa={ficha.casa}
          baldosa
          tamano={58}
          etiqueta={t("strategies_crest", { name: ficha.nombre })}
        />
        <div className="fi-cabeza-txt">
          <h1 ref={titulo}>{ficha.nombre}</h1>
          <p className="fi-autor">{subtitulo}</p>
        </div>
      </div>

      {cifra ? (
        <div className="fi-cifra">
          <b className="num">{porcentaje(cifra.valor, 1, locale)}</b>
          <div className="fi-cifra-meta">
            <span className="fi-cifra-sub">{cifra.etiqueta}</span>
            {cifra.dif != null && (
              <span className={`fi-cifra-dif num ${clase || "igual"}-t`}>
                {t("app_ficha_frente_sp_linea", { dif: signo(cifra.dif, 1, locale) })}
              </span>
            )}
          </div>
        </div>
      ) : (
        <p className="fi-frase">
          {t(ficha.estado === "proxima" || ficha.estado === "apuntada" ? "app_ficha_cartera_prox" : "app_ficha_cartera_hoy")}
        </p>
      )}
    </div>
  );
}
