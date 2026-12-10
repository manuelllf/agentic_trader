"use client";

// Cabecera de las páginas de lectura y producto (maqueta Páginas v1): chevron con el título de donde vienes; si se llega
// por un enlace de fuera, la cabecera de las pestañas («⋯» o Entrar, y la campana). `RecordarOrigen` va en el layout.
// En las páginas públicas añade el selector EN|ES y el aviso de idioma; en la app no cambia nada.

import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import Enlace from "@/components/Enlace";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { enlacesDeIdioma, paginaPublicaIdioma } from "@/i18n/locale";
import { anotarTitulo, cambioDeRuta, origenEn, pilaGuardada } from "@/lib/liga/origen";
import { Sesion } from "../_sesion/Sesion";
import { CabeceraApp } from "./CabeceraApp";
import { Marca } from "./Marca";

// La pila de sesión no avisa de sus cambios: se lee en cada render, que es cuando hace falta.
const sinSuscripcion = () => () => {};

/** Anota cada cambio de ruta de la liga (y el título cuando ya está puesto) para saber de dónde se viene. */
export function RecordarOrigen() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    cambioDeRuta(pathname);
    const id = window.setTimeout(() => anotarTitulo(pathname, document.title), 400);
    return () => window.clearTimeout(id);
  }, [pathname]);
  return null;
}

export function CabeceraPagina({ titulo, derecha }: { titulo: string; derecha?: ReactNode }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  // sessionStorage solo existe en el navegador: en el servidor y en la hidratación la pila es null (sin chevron).
  const pila = useSyncExternalStore(sinSuscripcion, pilaGuardada, () => null);
  const origen = useMemo(() => (pathname ? origenEn(pila, pathname) : null), [pila, pathname]);
  const publica = pathname ? paginaPublicaIdioma(pathname) : false;
  const conIdioma = publica && pathname ? <>
    <SelectorIdioma actual={locale === "en" ? "en" : "es"} etiqueta={t("common_idioma")} enlaces={enlacesDeIdioma(pathname)} />
    <Sesion />
  </> : undefined;
  // En las públicas, como la portada: marca (o «‹» de donde vienes) a la izquierda y selector con Entrar a la derecha.
  // El título ya es el h1 de la página, así que no se repite en la barra (sin título centrado, no se pisa con el selector).
  if (publica) return <header className="cab cab-publica">
    {origen
      ? <button type="button" className="cu-atras" aria-label={t("account_volver_aria", { destino: origen.titulo })}
        onClick={() => router.back()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
          aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        <span>{origen.titulo}</span>
      </button>
      : <Enlace className="cab-marca" href="/" aria-label={t("portada_inicio")}><Marca /></Enlace>}
    <div className="cab-der">{derecha ?? conIdioma}</div>
  </header>;
  const cabecera = !origen
    ? <CabeceraApp titulo={titulo} derecha={derecha ?? conIdioma} comoTitulo="p" />
    : <header className="cab centrada">
      <button type="button" className="cu-atras" aria-label={t("account_volver_aria", { destino: origen.titulo })}
        onClick={() => router.back()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
          aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        <span>{origen.titulo}</span>
      </button>
      <p className="cab-titulo">{titulo}</p>
      <div className="cab-der">{derecha ?? conIdioma ?? <Sesion />}</div>
    </header>;
  return cabecera;
}
