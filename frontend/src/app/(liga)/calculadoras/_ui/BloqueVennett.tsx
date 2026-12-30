"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { localeTag, normalizeLocale, type Locale } from "@/i18n/locale";
import { ORDEN_ESTILOS } from "@/lib/liga/portada";
import { crearFormateadores } from "./formato";

export type EstiloVennett = {
  pasan: number;
  elegidas: { nombre: string; nota: number }[];
};

export type DatosVennett = {
  total: number;
  fecha: string;
  estilos: Record<string, EstiloVennett>;
};

function formatearFechaNuevaYork(iso: string, idioma: Locale): string {
  // Si solo llega YYYY-MM-DD, ancla al mediodía UTC para conservar el día en Nueva York.
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat(localeTag(idioma), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/New_York",
  }).format(fecha);
}

export function BloqueVennett({ datos }: { datos: DatosVennett | null }) {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const [clave, setClave] = useState<string>(ORDEN_ESTILOS[0]);

  if (!datos) return null;
  const actual = datos.estilos[clave];
  if (!actual) return null;

  const fmt = crearFormateadores(idioma);
  const fecha = formatearFechaNuevaYork(datos.fecha, idioma);
  const estilo = t(`builder_style_${clave}_titulo`);
  const slug = `estrategia-${clave}`;

  return (
    <section className="calc-vennett" aria-label={t("calc_vennett_aria")}>
      <h2>{t("calc_vennett_titulo")}</h2>

      <div className="calc-vennett-chips" role="group" aria-label={t("calc_vennett_estilos_aria")}>
        {ORDEN_ESTILOS.filter((c) => datos.estilos[c]).map((c) => (
          <button
            key={c}
            type="button"
            className="calc-vennett-chip"
            aria-pressed={c === clave}
            onClick={() => setClave(c)}
          >
            {t(`builder_style_${c}_titulo`)}
          </button>
        ))}
      </div>

      <p className="calc-vennett-resumen" aria-live="polite">
        {t("calc_vennett_resumen", {
          total: fmt.numAgrupado.format(datos.total),
          pasan: fmt.numAgrupado.format(actual.pasan),
          estilo,
          fecha,
        })}
      </p>

      {actual.elegidas.length > 0 && (
        <>
          <h3>{t("calc_vennett_elegidas")}</h3>
          <ul className="calc-vennett-elegidas">
            {actual.elegidas.map((e, i) => (
              <li key={`${e.nombre}-${i}`}>
                <span>{e.nombre}</span>
                <span className="calc-vennett-nota">{t("calc_vennett_nota", { nota: fmt.num.format(e.nota) })}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="calc-vennett-aviso">{t("calc_vennett_aviso", { fecha })}</p>

      <div className="calc-vennett-enlaces">
        <Link prefetch={false} className="calc-btn" href={`/estrategias/${slug}`}>
          {t("calc_vennett_ver_estilo")}
        </Link>
        <Link prefetch={false} className="calc-btn" href="/crear">
          {t("calc_vennett_probar")}
        </Link>
      </div>
    </section>
  );
}
