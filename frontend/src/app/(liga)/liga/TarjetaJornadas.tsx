"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { fecha, signo } from "@vennett/liga-dominio";
import { claseRetorno } from "../_ui/claseRetorno";

export type Signo = "+" | "-" | "0";

/** Una jornada de la tarjeta: un signo por estrategia, en el orden de la tabla. */
export type VistaJornadaTarjeta = {
  id: number; numero: number; enJuego: boolean; signos: Signo[]; ganan: number; total: number; sp: number | null;
  /** Formada pero aún no empezada: enseña cuándo empieza en vez del S&P. */
  pendiente?: boolean; diaInicio?: string;
};

/**
 * «Cómo han ido las jornadas», igual que la app: una columna de puntos por jornada y la marca del S&P.
 * Con `cabecera` (sesión iniciada) el resumen manda en la cabecera de Liga: cifra partida, una línea
 * de contexto y la tira sobre la luz; sin sesión conserva la tarjeta clásica tal cual.
 */
export function TarjetaJornadas({ jornadas, cabecera = false, elegidaId = null, onElegir, subtitulo }: {
  jornadas: VistaJornadaTarjeta[];
  cabecera?: boolean;
  elegidaId?: number | null;
  onElegir?: (id: number) => void;
  subtitulo?: ReactNode;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [abierta, setAbierta] = useState(true);
  const [elegidaInterna, setElegidaInterna] = useState<number | null>(null);
  const elegida = onElegir ? elegidaId : elegidaInterna;
  const actual = jornadas.find((j) => j.enJuego) ?? jornadas[jornadas.length - 1];
  if (!actual) return null;
  const sel = jornadas.find((j) => j.id === elegida) ?? actual;
  const estado = sel.pendiente
    ? t("app_liga_jornadas_estado_pendiente", { fecha: fecha(sel.diaInicio ?? "", new Date(), locale) })
    : t(sel.enJuego ? "app_liga_jornadas_estado_curso" : "app_liga_jornadas_estado_cerrada");
  const resumen = !sel.pendiente && sel.sp !== null
    ? t("app_liga_jornadas_resumen_sp", { numero: sel.numero, estado, sp: signo(sel.sp, 1, locale) })
    : t("app_liga_jornadas_resumen", { numero: sel.numero, estado });
  const ganan = !sel.pendiente && sel.total > 0
    ? t(sel.enJuego ? "app_liga_jornadas_ganan" : "app_liga_jornadas_ganaron", { ganan: sel.ganan, total: sel.total })
    : null;
  const elegir = (id: number) => { if (onElegir) onElegir(id); else setElegidaInterna(id); };

  const columnas = (
    <div className="lv-jornadas-cols">
      {jornadas.map((j) => {
        // Los que ganan al S&P se apilan abajo, junto a la marca.
        const signos = [...j.signos].sort((a, b) => (a === "+" ? 1 : 0) - (b === "+" ? 1 : 0));
        const marca = claseRetorno(j.sp, 1) || "nula";
        const pulsable = j.enJuego || j.total > 0;
        return (
          <button type="button" key={j.id} className={`lv-jornada-col${j.id === sel.id ? " elegida" : ""}`}
            aria-label={t("app_liga_jornadas_aria", { numero: j.numero })} aria-pressed={j.id === sel.id}
            disabled={!pulsable} onClick={() => elegir(j.id)}>
            <span className="lv-col-puntos">{signos.map((s, i) => <i key={i} className={s === "+" ? "gana" : undefined} />)}</span>
            <span className={`marca ${marca}`} />
            <span className="num">{j.numero}</span>
          </button>
        );
      })}
    </div>
  );
  const leyenda = (
    <p className="lv-jornadas-leyenda">
      <span><i className="punto" />{t("app_liga_jornadas_leyenda_gana")}</span>
      <span><i className="raya" />{t("app_liga_jornadas_leyenda_sp")}</span>
    </p>
  );
  const chevron = (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={abierta ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
  );
  // viewBox ajustado al trazo visible para que el extremo derecho caiga exacto sobre el borde de la tarjeta.
  const chevronCabecera = (
    <svg viewBox="4.5 7 15 10" aria-hidden="true"><path d={abierta ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
  );

  if (!cabecera) {
    return (
      <section className="lv-jornadas">
        <button type="button" className="lv-jornadas-cab" aria-expanded={abierta} onClick={() => setAbierta(!abierta)}>
          <span>{t("app_liga_jornadas_titulo")}</span>
          {chevron}
        </button>
        {abierta && <>
          {columnas}
          <p className="lv-jornadas-resumen num">{resumen}</p>
          {ganan && <p className="lv-jornadas-ganan">{ganan}</p>}
          {leyenda}
        </>}
      </section>
    );
  }

  const caption = sel.pendiente || sel.sp === null || sel.total <= 0
    ? resumen
    : t(sel.enJuego ? "app_liga_jornadas_cab_ganan" : "app_liga_jornadas_cab_ganaron",
      { numero: sel.numero, ganan: sel.ganan, total: sel.total });
  const textoCifra = !sel.pendiente && sel.sp !== null ? signo(sel.sp, 1, locale) : null;
  const corte = textoCifra ? Math.max(textoCifra.lastIndexOf(","), textoCifra.lastIndexOf(".")) : -1;
  const entero = textoCifra && corte > 0 ? textoCifra.slice(0, corte) : textoCifra;
  const resto = textoCifra && corte > 0 ? textoCifra.slice(corte) : "";

  return (
    <section className="lv-jornadas">
      <div className="lv-jor-cabecera">
        <button type="button" className="lv-jornadas-cab" aria-expanded={abierta} onClick={() => setAbierta(!abierta)}>
          <span className="sr-only">{t("app_liga_jornadas_titulo")}</span>
          {chevronCabecera}
        </button>
        {entero && (
          <p className="lv-jor-cifra num">{entero}<span className="lv-jor-dec">{resto}{"\u00A0"}%</span></p>
        )}
        <p className="lv-jor-caption">{caption}</p>
      </div>
      {abierta && <>
        {subtitulo && <div className="lv-jor-sub">{subtitulo}</div>}
        {columnas}
        {leyenda}
      </>}
    </section>
  );
}
