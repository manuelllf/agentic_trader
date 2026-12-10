"use client";

// Pie con el idioma para las páginas de lectura públicas (cómo funciona, aprender, estrategias, lo legal).
// Sustituye al selector de la cabecera: el aviso y el selector van abajo, como en el resto de la web pública.
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AvisoIdioma } from "@/components/AvisoIdioma";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { enlacesDeIdioma } from "@/i18n/locale";
import { quitarIdioma } from "@/i18n/rutas";
import "./pie-idioma-publico.css";

// Las páginas que llevaban el selector en la cabecera (CabeceraPagina en público). No incluye la portada,
// el registro ni la app: esas tienen su propio pie o son de la cuenta.
const PAGINAS_DE_LECTURA = /^\/(como-funciona|quienes-somos|politica-editorial|estrategias|aprender|legal)(\/|$)/;

export function PieIdiomaPublico() {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  if (!PAGINAS_DE_LECTURA.test(quitarIdioma(pathname))) return null;
  const idioma = locale === "en" ? "en" : "es";
  const enlaces = enlacesDeIdioma(pathname);
  return <footer className="pie-idioma-publico">
    <SelectorIdioma actual={idioma} etiqueta={t("common_idioma")} enlaces={enlaces} />
    <AvisoIdioma idioma={idioma} enlaces={enlaces} />
  </footer>;
}
