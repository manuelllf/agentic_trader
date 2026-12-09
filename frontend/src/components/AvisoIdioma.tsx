"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { enlacesDeIdioma, LOCALE_COOKIE, paginaPublicaIdioma, readCookie, recordarIdioma } from "@/i18n/locale";
import "./aviso-idioma.css";

const CERRADO_EN_SESION = "vennett-aviso-idioma-cerrado";
const sinSuscripcion = () => () => {};

// Enlace a la versión en inglés si el aviso debe salir; null en el servidor y en las páginas que no lo llevan.
// El idioma del dispositivo viene de `data-idioma-dispositivo` en el servidor, no de navigator: así un buscador
// que renderiza en inglés no ve el aviso.
function hrefAviso(ruta: string, locale: string): string | null {
  const dispositivo = document.body.dataset.idiomaDispositivo;
  const elegido = readCookie(LOCALE_COOKIE, document.cookie);
  let cerrado = false;
  try { cerrado = sessionStorage.getItem(CERRADO_EN_SESION) === "1"; } catch { /* sin almacenamiento: el aviso sale */ }
  const mostrar = locale === "es" && dispositivo === "en" && !elegido && !cerrado && paginaPublicaIdioma(ruta);
  return mostrar ? `${enlacesDeIdioma(ruta).en}${window.location.search}` : null;
}

export function AvisoIdioma() {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  const [ocultoAhora, setOcultoAhora] = useState(false);
  const hrefEn = useSyncExternalStore(sinSuscripcion, () => hrefAviso(pathname, locale), () => null);

  if (!hrefEn || ocultoAhora) return null;
  return <section className="aviso-idioma" aria-label={t("common_idioma")}>
    <p>{t("idioma_aviso_texto")}</p>
    <div className="aviso-idioma-acciones">
      <Link className="aviso-idioma-principal" href={hrefEn} lang="en" hrefLang="en" onClick={() => recordarIdioma("en")}>
        {t("idioma_aviso_ver_en")}</Link>
      <button type="button" className="aviso-idioma-secundario" onClick={() => { recordarIdioma("es"); setOcultoAhora(true); }}>
        {t("idioma_aviso_seguir_es")}</button>
      <button type="button" className="aviso-idioma-cerrar" aria-label={t("idioma_aviso_cerrar")}
        onClick={() => { try { sessionStorage.setItem(CERRADO_EN_SESION, "1"); } catch { /* sin almacenamiento: solo se oculta */ } setOcultoAhora(true); }}>×</button>
    </div>
  </section>;
}
