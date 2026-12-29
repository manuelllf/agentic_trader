"use client";

// Cabecera de todas las páginas públicas: limpia arriba del todo y, al bajar, una cápsula de cristal de lado a lado.
// Icono y nombre, ocho entradas, idioma, Entrar y «Crear una estrategia». Hasta 1280 px el menú es una hoja.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import Link from "@/components/Enlace";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { Marca } from "./Marca";
import { MENU_PUBLICO, hrefPublico, seccionActiva } from "./enlacesPublicos";
import { useEnlacesDeIdioma } from "./useEnlacesDeIdioma";
import "./marco-publico.css";

const ANCHO_ESCRITORIO = "(min-width: 1280px)";

function IconoMenu({ cerrar }: { cerrar: boolean }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={cerrar ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
  </svg>;
}

/** La hoja del menú: se cierra con Escape, al pulsar un enlace o al pasar a escritorio, y bloquea el scroll del fondo. */
function useHojaDelMenu(boton: RefObject<HTMLButtonElement | null>) {
  const [abierta, setAbierta] = useState(false);
  useEffect(() => {
    document.body.classList.toggle("cp-sin-scroll", abierta);
    if (!abierta) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierta(false);
      boton.current?.focus();
    };
    const escritorio = window.matchMedia(ANCHO_ESCRITORIO);
    const alCambiar = (e: MediaQueryListEvent) => { if (e.matches) setAbierta(false); };
    document.addEventListener("keydown", escape);
    escritorio.addEventListener("change", alCambiar);
    return () => {
      document.body.classList.remove("cp-sin-scroll");
      document.removeEventListener("keydown", escape);
      escritorio.removeEventListener("change", alCambiar);
    };
  }, [abierta, boton]);
  const alternar = useCallback(() => setAbierta((a) => !a), []);
  const cerrar = useCallback(() => setAbierta(false), []);
  return { abierta, alternar, cerrar };
}

/** `conSesion` cambia Entrar por el enlace a la cuenta; `enLiga` la limita a la clasificación sin sesión, sin escritorio. */
export function CabeceraPublica({ conSesion = false, enLiga = false }: { conSesion?: boolean; enLiga?: boolean }) {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const pathname = usePathname() ?? "/";
  const enlacesIdioma = useEnlacesDeIdioma();
  const boton = useRef<HTMLButtonElement>(null);
  const hoja = useHojaDelMenu(boton);
  const activa = seccionActiva(pathname);
  // Cuenta y Entrar no son del menú: solo van a `/en` si esa página tiene versión inglesa.
  const acceso = conSesion
    ? { href: rutaEnIdioma("/cuenta", idioma), etiqueta: t("common_cuenta") }
    : { href: rutaEnIdioma("/entrar", idioma), etiqueta: t("account_entrar") };
  const crear = { href: rutaEnIdioma("/registrar?next=/crear", idioma), etiqueta: t("publico_crear") };
  const enlace = (m: (typeof MENU_PUBLICO)[number], clase?: string) => (
    <Link key={m.id} prefetch={false} className={clase} href={hrefPublico(m.ruta, idioma)}
      aria-current={m.id === activa ? "page" : undefined}>{clase ? <strong>{t(m.etiqueta)}</strong> : t(m.etiqueta)}</Link>
  );
  const deLiga = enLiga ? " cp-liga" : "";

  return <>
    <header className={`cp-cab${deLiga}${hoja.abierta ? " cp-abierta" : ""}`}>
      <div className="cp-dentro">
        <Link prefetch={false} className="wordmark cp-marca" href={hrefPublico("/", idioma)} aria-label={t("publico_inicio_aria")}><Marca /></Link>
        <nav className="cp-nav" aria-label={t("publico_nav_aria")}>
          {MENU_PUBLICO.map((m) => enlace(m))}
        </nav>
        <div className="cp-der">
          <span className="cp-idioma"><SelectorIdioma actual={idioma} etiqueta={t("common_idioma")} enlaces={enlacesIdioma} /></span>
          <Link prefetch={false} className="btn small cp-acceso" href={acceso.href}>{acceso.etiqueta}</Link>
          <Link prefetch={false} className="btn pri small cp-crear" href={crear.href}>{crear.etiqueta}</Link>
          <button ref={boton} type="button" className="cp-menu-btn" aria-expanded={hoja.abierta} aria-controls="cp-hoja"
            aria-label={t(hoja.abierta ? "publico_menu_cerrar" : "publico_menu_abrir")} onClick={hoja.alternar}>
            <IconoMenu cerrar={hoja.abierta} />
          </button>
        </div>
      </div>
    </header>
    {/* La hoja va fuera de la cabecera: el desenfoque de esta encierra a los hijos fijos en su alto. */}
    <div className={`cp-hoja${deLiga}`} id="cp-hoja" role="dialog" aria-label={t("publico_menu_titulo")} hidden={!hoja.abierta}
      onClick={(e) => { if ((e.target as HTMLElement).closest("a")) hoja.cerrar(); }}>
      {MENU_PUBLICO.map((m) => enlace(m, "cp-fila"))}
      <div className="cp-hoja-pie">
        <Link prefetch={false} className="btn pri wide" href={crear.href}>{crear.etiqueta}</Link>
        <Link prefetch={false} className="btn wide" href={acceso.href}>{acceso.etiqueta}</Link>
        <SelectorIdioma actual={idioma} etiqueta={t("common_idioma")} enlaces={enlacesIdioma} />
      </div>
    </div>
  </>;
}
