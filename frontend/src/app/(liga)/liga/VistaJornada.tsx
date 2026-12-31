"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { escudoCasa } from "../_ui/Escudo";
import { precargarFicha } from "@/lib/liga/ficha";
import type { JornadaDetalle, Portada, SignosJornada } from "@/lib/liga/api";
import { fecha, jornadaEmpezada, signo } from "@vennett/liga-dominio";
import { ListaRanking, type EntradaRanking } from "./ListaRanking";
import type { Signo, VistaJornadaTarjeta } from "./TarjetaJornadas";

// «Esta semana» (maqueta v12): las estrategias con cifra, numeradas de mejor a peor, con su gráfica de
// la semana y la diferencia con el S&P. Sin grupos: el color de la píldora ya dice quién va ganando.
type Traducir = (key: string, values?: Record<string, number | string>) => string;

/** Filas de «Esta semana»; vacío si ninguna estrategia tiene cifra todavía. */
export function entradasDeJornada(
  detalle: JornadaDetalle, miAlias: string | null, onAbrir: (id: string | null) => void,
): EntradaRanking[] {
  const conDatos = detalle.filas.filter((f) => f.rentabilidad !== null);
  // Solo el nombre: la tuya ya va enmarcada y las de la casa llevan su escudo.
  return conDatos.map((f, i) => {
    const id = f.equipo.id;
    const tuya = !f.equipo.casa && !!miAlias && f.equipo.autor === miAlias;
    const semilla = id ? {
      id, nombre: f.equipo.nombre, escudo: f.equipo.escudo, casa: f.equipo.casa,
      autor: f.equipo.autor, esDueno: tuya,
      rentabilidad: Number(f.rentabilidad),
      difSp: f.dif_sp == null ? null : Number(f.dif_sp),
    } : undefined;
    return {
      clave: id ?? `p${i}`,
      id,
      semilla,
      puesto: i + 1,
      nombre: f.equipo.nombre,
      sub: "",
      escudo: f.equipo.casa ? escudoCasa(f.equipo.casa) : f.equipo.escudo,
      casa: f.equipo.casa,
      serie: f.serie,
      vs: f.dif_sp == null ? null : Number(f.dif_sp),
      rentabilidad: Number(f.rentabilidad),
      tuya,
      onAbrir: () => onAbrir(id),
      alAcercar: id ? () => precargarFicha(id, semilla) : undefined,
    };
  });
}

/** Cabecera de la lista de la semana: el S&P de la jornada si ya hay cifra. */
export function cabeceraDeJornada(detalle: JornadaDetalle, t: Traducir, locale: "es" | "en"): string {
  const sp = detalle.jornada.sp_rentabilidad;
  return sp == null ? t("league_este_mes") : t("app_liga_semana_sp", { sp: signo(Number(sp), 1, locale) });
}

/** Detalle que muestra «Esta semana»: la en juego solo si ya empezó; si no, la última cerrada. */
export function semanaVisible(
  portada: Pick<Portada, "en_juego" | "ultima_cerrada">,
  detalleEnJuego: JornadaDetalle | string | undefined,
  ahora: Date,
): JornadaDetalle | string | undefined | null {
  if (!portada.en_juego) return detalleEnJuego ?? portada.ultima_cerrada;
  if (jornadaEmpezada(portada.en_juego.dia_inicio, ahora)) return detalleEnJuego;
  // Sin ninguna cerrada aún manda la formada pendiente, no la siguiente programada.
  return portada.ultima_cerrada ?? detalleEnJuego;
}

/** Total de jornadas junto a la próxima: el de su temporada, aunque la visible sea la anterior. */
export function totalDeLaProxima(
  portada: Pick<Portada, "temporada" | "temporada_proxima">,
): number | undefined {
  return portada.temporada_proxima?.n_jornadas ?? portada.temporada?.n_jornadas;
}

/** La tarjeta, sin mezclar temporadas: la en juego solo entra si es de la temporada que se enseña. */
export function jornadasDeLaTarjeta(
  recientes: readonly SignosJornada[],
  portada: Pick<Portada, "temporada" | "en_juego">,
  detalleEnJuego: JornadaDetalle | string | undefined,
  ahora: Date,
): VistaJornadaTarjeta[] {
  const enJuego = portada.en_juego;
  const lista: VistaJornadaTarjeta[] = recientes
    .filter((j) => j.id !== enJuego?.id)
    .map((j) => ({ ...j, enJuego: false, sp: j.sp == null ? null : Number(j.sp) }));
  const mismaTemporada = !portada.temporada || enJuego?.temporada_id == null
    || enJuego.temporada_id === portada.temporada.id;
  if (enJuego && mismaTemporada && typeof detalleEnJuego === "object" && detalleEnJuego) {
    const signos: Signo[] = detalleEnJuego.filas.map((f) => {
      if (f.dif_sp == null) return "0";
      const dif = Number(f.dif_sp);
      return dif > 0 ? "+" : dif < 0 ? "-" : "0";
    });
    const sp = detalleEnJuego.jornada.sp_rentabilidad;
    const empezada = jornadaEmpezada(enJuego.dia_inicio, ahora);
    lista.push({ id: enJuego.id, numero: enJuego.numero, enJuego: empezada, pendiente: !empezada,
      diaInicio: enJuego.dia_inicio, signos,
      ganan: signos.filter((s) => s === "+").length, total: signos.length, sp: sp == null ? null : Number(sp) });
  }
  return lista.sort((a, b) => a.numero - b.numero).slice(-10);
}

/** Pie de la lista de la semana: cotizaciones en vivo o cierre, como en la app. */
export function pieDeJornada(detalle: JornadaDetalle, t: Traducir, locale: "es" | "en"): string | null {
  const hora = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  return detalle.en_vivo
    ? (detalle.actualizado ? t("app_liga_pie_vivo_hora", { hora: hora(detalle.actualizado) }) : t("app_liga_pie_vivo"))
    : detalle.hasta ? t("app_liga_pie_cierre", { fecha: fecha(detalle.hasta, new Date(), locale) }) : null;
}

export function VistaJornada({
  detalle, miAlias, onAbrir,
}: { detalle: JornadaDetalle; miAlias: string | null; onAbrir: (id: string | null) => void }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const entradas = entradasDeJornada(detalle, miAlias, onAbrir);
  if (entradas.length === 0) {
    return (
      <p className="callout" style={{ marginTop: 20 }}>
        {t("league_jornada_sin_cierres")}
      </p>
    );
  }
  const pie = pieDeJornada(detalle, t, locale);
  return (
    <>
      <ListaRanking
        cabecera={cabeceraDeJornada(detalle, t, locale)}
        entradas={entradas} />
      {pie && <p className="lv-pie">{pie}</p>}
    </>
  );
}
