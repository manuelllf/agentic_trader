"use client";

// Cabeza de la ficha como v16: escudo 40, nombre con su subtítulo en la misma línea,
// diferencia del periodo seleccionado como cifra protagonista y leyenda de una línea.

import { useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { localeTag, normalizeLocale, type Locale } from "@/i18n/locale";
import { Escudo, escudoCasa } from "../../_ui/Escudo";
import { useTituloEnCabecera } from "../../_ui/useTituloEnCabecera";
import { claseDe } from "../../liga/ListaRanking";
import type { Ficha } from "@/lib/liga/api";
import { porcentaje } from "@vennett/liga-dominio";

export type CifraPeriodo = { dif: number; propio: number; sp: number };

/** La semana en curso o la última cerrada: etiqueta, rentabilidad y diferencia frente al S&P. */
export function cifraSemana(ficha: Ficha): { clave: string; valor: number; dif: number | null } | null {
  const mercado = ficha.mercado ?? null;
  if (mercado?.rentabilidad != null && mercado.sp500 != null) {
    const valor = Number(mercado.rentabilidad);
    return {
      clave: mercado.en_vivo ? "app_ficha_esta_semana" : "app_ficha_semana_cerrada",
      valor,
      dif: mercado.diferencia != null ? Number(mercado.diferencia) : valor - Number(mercado.sp500),
    };
  }
  const cerrada = [...ficha.jornadas].reverse().find((j) => j.rentabilidad != null) ?? null;
  if (cerrada && cerrada.rentabilidad != null) {
    const valor = Number(cerrada.rentabilidad);
    return { clave: "app_ficha_semana_cerrada", valor, dif: cerrada.sp500 != null ? valor - Number(cerrada.sp500) : null };
  }
  return null;
}

function partirNumero(valor: number, locale: Locale) {
  const partes = new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    .formatToParts(Math.abs(valor));
  return {
    entero: partes.find((p) => p.type === "integer")?.value ?? "0",
    sep: partes.find((p) => p.type === "decimal")?.value ?? ",",
    dec: partes.find((p) => p.type === "fraction")?.value ?? "0",
  };
}

export function CabezaFicha({ ficha, cifra }: { ficha: Ficha; cifra: CifraPeriodo | null }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const titulo = useRef<HTMLHeadingElement>(null);
  useTituloEnCabecera(titulo);

  const subtitulo = ficha.casa || ficha.es_dueno ? ""
    : ficha.autor ? t("strategies_by_author", { author: ficha.autor })
      : t("strategies_retired");

  const cerrada = cifraSemana(ficha);
  const figura: CifraPeriodo | null = cifra
    ?? (cerrada?.dif != null ? { dif: cerrada.dif, propio: cerrada.valor, sp: cerrada.valor - cerrada.dif } : null);
  const clase = claseDe(figura?.dif ?? null);
  const partes = figura ? partirNumero(figura.dif, locale) : null;

  return (
    <div className="fi-cabeza-bloque">
      <div className="fi-cabeza">
        <Escudo
          valor={ficha.casa ? escudoCasa(ficha.casa) : ficha.escudo}
          casa={ficha.casa}
          baldosa
          tamano={40}
          etiqueta={t("strategies_crest", { name: ficha.nombre })}
        />
        <div className="fi-cabeza-txt">
          <h1 ref={titulo}>{ficha.nombre}</h1>
          {subtitulo && <p className="fi-autor">{subtitulo}</p>}
        </div>
      </div>

      {figura && partes ? (
        <div className="fi-cifra-bloque">
          <p className="fi-cifra num">
            <span className="fi-cif-int">{figura.dif < 0 ? "\u2212" : "+"}{partes.entero}</span>
            <span className="fi-cif-dec">{partes.sep}{partes.dec}</span>
            <span className="fi-cif-unidad">{t("app_ficha_puntos_unidad")}</span>
          </p>
          <p className={`fi-flecha num ${clase || "igual"}-t`}>
            <svg className={figura.dif >= 0 ? "arriba" : undefined} width="8" height="6" viewBox="0 0 8 6" aria-hidden="true">
              <path d="M0 0H8L4 6Z" fill="currentColor" />
            </svg>
            {t("app_ficha_frente_sp500")}
          </p>
          <div className="fi-leyenda num">
            <span className="fi-ley-item">
              <i className="fi-ley-punto propia" aria-hidden="true" />
              {ficha.nombre}
              <b>{porcentaje(figura.propio, 1, locale)}</b>
            </span>
            <span className="fi-ley-item">
              <i className="fi-ley-punto sp" aria-hidden="true" />
              {t("app_ficha_sp_col")}
              <b>{porcentaje(figura.sp, 1, locale)}</b>
            </span>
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
