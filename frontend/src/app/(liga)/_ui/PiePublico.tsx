"use client";

// Pie de todas las páginas públicas: lema, cuatro grupos de enlaces (plegables en móvil), lo legal con el idioma y el aviso.
import Link from "@/components/Enlace";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { ENLACES_LEGALES, gruposPie, hrefPublico, type EnlacePublico } from "./enlacesPublicos";
import { PieIdiomaPublico } from "./PieIdiomaPublico";
import "./marco-publico.css";

/** El año en hora de Madrid, igual en servidor y navegador: 2026 y, desde 2027, 2026-2027. */
export function textoCopyright(ahora: Date): string {
  const anio = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric" }).format(ahora));
  return anio <= 2026 ? "2026" : `2026-${anio}`;
}

export function PiePublico({ conActivos = true }: { conActivos?: boolean }) {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const grupos = gruposPie(conActivos);
  const [abierto, setAbierto] = useState<string | null>(null);
  const etiqueta = (e: EnlacePublico) => e.traducir ? t(e.etiqueta) : e.etiqueta;
  const enlace = (e: EnlacePublico) => <Link prefetch={false} href={hrefPublico(e.ruta, idioma)}>{etiqueta(e)}</Link>;
  return <footer className="pp">
    <div className="pp-dentro">
      <p className="pp-lema">{t("publico_pie_lema")}</p>
      <div className="pp-grupos">
        {grupos.map((g) => <nav key={g.clave} aria-labelledby={g.clave} data-abierto={abierto === g.clave || undefined}>
          <p className="pp-titulo" id={g.clave}>{t(g.clave)}</p>
          {/* Solo se ve en móvil; los enlaces siguen en el HTML aunque el grupo esté plegado. */}
          <button type="button" className="pp-abrir" aria-labelledby={g.clave} aria-expanded={abierto === g.clave}
            onClick={() => setAbierto(abierto === g.clave ? null : g.clave)} />
          <ul>{g.enlaces.map((e) => <li key={e.ruta}>{enlace(e)}</li>)}</ul>
        </nav>)}
      </div>
      <div className="pp-fila-legal">
        <nav className="pp-legal-enlaces" aria-label={t("publico_legal_aria")}>
          {ENLACES_LEGALES.map((e) => <Link key={e.ruta} prefetch={false} href={hrefPublico(e.ruta, idioma)}>{etiqueta(e)}</Link>)}
        </nav>
        <PieIdiomaPublico />
      </div>
      <div className="pp-aviso">
        <p>{t("publico_pie_aviso")}</p>
        {/* Una página guardada antes de fin de año puede diferir del navegador justo al cambiar. */}
        <p suppressHydrationWarning>{t("publico_pie_copyright", { anio: textoCopyright(new Date()) })}</p>
      </div>
    </div>
  </footer>;
}
