"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { fecha, signo } from "@vennett/liga-dominio";

export type Signo = "+" | "-" | "0";

/** Una jornada de la tarjeta: un signo por estrategia, en el orden de la tabla. */
export type VistaJornadaTarjeta = {
  id: number; numero: number; enJuego: boolean; signos: Signo[]; ganan: number; total: number; sp: number | null;
  /** Formada pero aún no empezada: enseña cuándo empieza en vez del S&P. */
  pendiente?: boolean; diaInicio?: string;
};

/** «Cómo han ido las jornadas», igual que la app: una columna de puntos por jornada y la marca del S&P. */
export function TarjetaJornadas({ jornadas }: { jornadas: VistaJornadaTarjeta[] }) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [abierta, setAbierta] = useState(true);
  const [elegida, setElegida] = useState<number | null>(null);
  const actual = jornadas.find((j) => j.enJuego) ?? jornadas[jornadas.length - 1];
  if (!actual) return null;
  const sel = jornadas.find((j) => j.id === elegida) ?? actual;
  const estado = sel.pendiente
    ? t("app_liga_jornadas_estado_pendiente", { fecha: fecha(sel.diaInicio ?? "", new Date(), locale) })
    : t(sel.enJuego ? "app_liga_jornadas_estado_curso" : "app_liga_jornadas_estado_cerrada");
  const resumen = !sel.pendiente && sel.sp !== null
    ? t("app_liga_jornadas_resumen_sp", { numero: sel.numero, estado, sp: signo(sel.sp, 1, locale) })
    : t("app_liga_jornadas_resumen", { numero: sel.numero, estado });

  return (
    <section className="lv-jornadas">
      <button type="button" className="lv-jornadas-cab" aria-expanded={abierta} onClick={() => setAbierta(!abierta)}>
        <span>{t("app_liga_jornadas_titulo")}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={abierta ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
      </button>
      {abierta && <>
        <div className="lv-jornadas-cols">
          {jornadas.map((j) => {
            // Los que ganan al S&P se apilan abajo, junto a la marca.
            const signos = [...j.signos].sort((a, b) => (a === "+" ? 1 : 0) - (b === "+" ? 1 : 0));
            const marca = j.sp !== null && j.sp > 0 ? "bien" : j.sp !== null && j.sp < 0 ? "mal" : "nula";
            const pulsable = j.enJuego || j.total > 0;
            return (
              <button type="button" key={j.id} className={`lv-jornada-col${j.id === sel.id ? " elegida" : ""}`}
                aria-label={t("app_liga_jornadas_aria", { numero: j.numero })} aria-pressed={j.id === sel.id}
                disabled={!pulsable} onClick={() => setElegida(j.id)}>
                <span className="lv-col-puntos">{signos.map((s, i) => <i key={i} className={s === "+" ? "gana" : undefined} />)}</span>
                <span className={`marca ${marca}`} />
                <span className="num">{j.numero}</span>
              </button>
            );
          })}
        </div>
        <p className="lv-jornadas-resumen num">{resumen}</p>
        {!sel.pendiente && sel.total > 0 && <p className="lv-jornadas-ganan">
          {t(sel.enJuego ? "app_liga_jornadas_ganan" : "app_liga_jornadas_ganaron", { ganan: sel.ganan, total: sel.total })}
        </p>}
        <p className="lv-jornadas-leyenda">
          <span><i className="punto" />{t("app_liga_jornadas_leyenda_gana")}</span>
          <span><i className="raya" />{t("app_liga_jornadas_leyenda_sp")}</span>
        </p>
      </>}
    </section>
  );
}
