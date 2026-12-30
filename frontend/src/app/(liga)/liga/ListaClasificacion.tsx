"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { precargarFicha } from "@/lib/liga/ficha";
import type { Clasificacion, FilaClasificacion } from "@/lib/liga/api";
import { signo } from "@vennett/liga-dominio";
import { escudoCasa } from "../_ui/Escudo";
import { ListaRanking, type EntradaRanking, type FilaRanking } from "./ListaRanking";

// La clasificación de la temporada (maqueta v12): las mismas filas que la semana, con el S&P de la
// temporada en la cabecera, los puestos movidos y los huecos hasta la tuya.
type Traducir = (key: string, values?: Record<string, number | string>) => string;

/** Textos de los huecos ya traducidos por quien llama; null si no hay hueco que anunciar. */
export function textosHuecosClasificacion(clasificacion: Clasificacion, t: Traducir): {
  huecoHastaTuya: string | null; masFilas: string | null;
} {
  const { filas, mias, total } = clasificacion;
  const ultima = filas.length ? filas[filas.length - 1].posicion : 0;
  const ultimaVisible = mias.length ? mias[mias.length - 1].posicion : ultima;
  const huecoHastaTuya = mias.length ? mias[0].posicion - ultima - 1 : 0;
  const huecoResto = total - ultimaVisible;
  return {
    huecoHastaTuya: huecoHastaTuya > 0 ? t("league_hueco_hasta_tuya", { count: huecoHastaTuya }) : null,
    masFilas: huecoResto > 0 ? t("league_mas_filas", { count: huecoResto }) : null,
  };
}

/** Cabecera de la clasificación: el S&P de la temporada si ya hay cifra. */
export function cabeceraDeClasificacion(clasificacion: Clasificacion, t: Traducir, locale: "es" | "en"): string {
  const sp = clasificacion.sp_temporada;
  return sp != null
    ? t("app_liga_temporada_sp", { sp: signo(Number(sp), 1, locale) })
    : t("league_lista_temporada");
}

export function entradasDeClasificacion({ clasificacion, miAlias, onAbrir }: {
  clasificacion: Clasificacion;
  miAlias: string | null;
  onAbrir: (id: string | null) => void;
}, huecos: { huecoHastaTuya: string | null; masFilas: string | null }): EntradaRanking[] {
  const { filas, mias } = clasificacion;
  const fila = (f: FilaClasificacion): FilaRanking => {
    const id = f.equipo.id;
    const tuya = !f.equipo.casa && !!miAlias && f.equipo.autor === miAlias;
    const semilla = id ? {
      id, nombre: f.equipo.nombre, escudo: f.equipo.escudo, casa: f.equipo.casa,
      autor: f.equipo.autor, esDueno: tuya,
      rentabilidad: f.acumulado ? Number(f.acumulado.rentabilidad) : null,
      difSp: f.acumulado ? Number(f.acumulado.diferencia_pp) : null,
    } : undefined;
    return {
      clave: id ?? `p${f.posicion}`,
      id,
      semilla,
      puesto: f.posicion,
      movimiento: f.movimiento,
      nombre: f.equipo.nombre,
      sub: "",
      escudo: f.equipo.casa ? escudoCasa(f.equipo.casa) : f.equipo.escudo,
      casa: f.equipo.casa,
      serie: f.serie,
      vs: f.acumulado ? Number(f.acumulado.diferencia_pp) : null,
      rentabilidad: f.acumulado ? Number(f.acumulado.rentabilidad) : null,
      tuya,
      onAbrir: () => onAbrir(id),
      alAcercar: id ? () => precargarFicha(id, semilla) : undefined,
    };
  };

  return [
    ...filas.map(fila),
    ...(huecos.huecoHastaTuya ? [{ hueco: huecos.huecoHastaTuya }] : []),
    ...mias.map(fila),
    ...(huecos.masFilas ? [{ hueco: huecos.masFilas }] : []),
  ];
}

export function ListaClasificacion({ clasificacion, miAlias, onAbrir }: {
  clasificacion: Clasificacion;
  miAlias: string | null;
  onAbrir: (id: string | null) => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const entradas = entradasDeClasificacion(
    { clasificacion, miAlias, onAbrir }, textosHuecosClasificacion(clasificacion, t),
  );
  return (
    <>
      {clasificacion.jornada_provisional != null && <p className="lv-nota">
        {t("liga_clasificacion_provisional_nota", { numero: clasificacion.jornada_provisional, total: clasificacion.temporada.n_jornadas })}
      </p>}
      <ListaRanking cabecera={cabeceraDeClasificacion(clasificacion, t, locale)}
        entradas={entradas} />
      <p className="lv-pie">{t("league_pie_orden")}</p>
    </>
  );
}
