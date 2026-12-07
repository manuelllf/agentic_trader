"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { escudoCasa } from "../_ui/Escudo";
import type { JornadaDetalle } from "@/lib/liga/api";
import { fecha, signo } from "@vennett/liga-dominio";
import { ListaRanking, type EntradaRanking } from "./ListaRanking";

// «Esta semana» (maqueta v12): las estrategias con cifra, numeradas de mejor a peor, con su gráfica de
// la semana y la diferencia con el S&P. Sin grupos: el color de la píldora ya dice quién va ganando.
export function VistaJornada({
  detalle, miAlias, onAbrir,
}: { detalle: JornadaDetalle; miAlias: string | null; onAbrir: (id: string | null) => void }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const formatDate = (value: string) => fecha(value, new Date(), locale);
  const formatTime = (value: string) => new Date(value).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const conDatos = detalle.filas.filter((f) => f.rentabilidad !== null);
  if (conDatos.length === 0) {
    return (
      <p className="callout" style={{ marginTop: 20 }}>
        {t("league_jornada_sin_cierres")}
      </p>
    );
  }
  // Solo el nombre: la tuya ya va enmarcada, las de la casa llevan su escudo y los puntos están en la píldora.
  const entradas: EntradaRanking[] = conDatos.map((f, i) => ({
    clave: f.equipo.id ?? `p${i}`,
    puesto: i + 1,
    nombre: f.equipo.nombre,
    sub: "",
    escudo: f.equipo.casa ? escudoCasa(f.equipo.casa) : f.equipo.escudo,
    casa: f.equipo.casa,
    serie: f.serie,
    vs: f.dif_sp == null ? null : Number(f.dif_sp),
    rentabilidad: Number(f.rentabilidad),
    puntos: f.puntos,
    tuya: !f.equipo.casa && !!miAlias && f.equipo.autor === miAlias,
    onAbrir: () => onAbrir(f.equipo.id),
  }));
  const sp = detalle.jornada.sp_rentabilidad;
  // Como la app: el S&P en la cabecera de la lista y el estado de las cotizaciones al pie.
  const pie = detalle.en_vivo
    ? (detalle.actualizado ? t("app_liga_pie_vivo_hora", { hora: formatTime(detalle.actualizado) }) : t("app_liga_pie_vivo"))
    : detalle.hasta ? t("app_liga_pie_cierre", { fecha: formatDate(detalle.hasta) }) : null;
  return (
    <>
      <ListaRanking
        cabecera={sp == null ? t("league_este_mes") : t("app_liga_semana_sp", { sp: signo(Number(sp), 1, locale) })}
        modos={["rent", "vs"]}
        etiquetas={{ vs: t("league_modo_vs"), rent: t("league_orden_rentabilidad"), pts: t("league_modo_puntos") }}
        entradas={entradas} />
      {pie && <p className="lv-pie">{pie}</p>}
    </>
  );
}
