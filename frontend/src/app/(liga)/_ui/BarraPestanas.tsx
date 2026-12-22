"use client";

import Image from "next/image";
import { Campana } from "../_avisos/Campana";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties, type MouseEvent } from "react";
import { useMontado } from "@/lib/montado";
import { normalizeLocale } from "@/i18n/locale";
import { quitarIdioma, rutaEnIdioma } from "@/i18n/rutas";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSesion } from "../_sesion/SesionContext";
import {
  getCatalogoAmpliado, getMercadoAmpliado, getPortada, misEstrategias, misLigas,
} from "@/lib/liga/api";
import { precargar } from "@/lib/liga/cache";
import { leerVolver } from "@/lib/liga/volver";
import { EstadoEnlace } from "./EstadoEnlace";
import { Marca } from "./Marca";

// `.tabbar` de la maqueta (DESIGN.md §5 y §6): Liga, Privadas, Crear y Mías, iconos de trazo
// en línea (nada de librería de iconos).
// Iconos de la app (SF Symbols): `relleno` se pinta lleno en la pestaña activa y `hueco` va en el color del fondo.
const PESTANAS = [
  {
    href: "/liga", clave: "liga", texto: "Liga",
    icono: <><rect className="relleno" x="4" y="11" width="4" height="9" rx="1.2" /><rect className="relleno" x="10" y="5" width="4" height="15" rx="1.2" />
      <rect className="relleno" x="16" y="8" width="4" height="12" rx="1.2" /></>,
  },
  {
    href: "/privadas", clave: "privadas", texto: "Privadas",
    icono: (
      <>
        <circle className="relleno" cx="9" cy="8" r="3.2" />
        <path className="relleno" d="M3 19.5c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5z" />
        <circle className="relleno" cx="16.5" cy="8.4" r="2.6" />
        <path className="relleno" d="M17 14.2c2.4.4 4 2.3 4 5.3h-3.6" />
      </>
    ),
  },
  {
    href: "/crear", clave: "crear", texto: "Crear",
    icono: <><circle className="relleno" cx="12" cy="12" r="9" /><path className="hueco" d="M12 8v8M8 12h8" /></>,
  },
  {
    href: "/mias", clave: "mias", texto: "Mías",
    icono: (
      <>
        <path className="relleno" d="M12 3.5l8.5 4.6L12 12.7 3.5 8.1z" />
        <path d="M3.5 12.4L12 17l8.5-4.6M3.5 16.4L12 21l8.5-4.6" />
      </>
    ),
  },
  {
    href: "/cuenta", clave: "cuenta",
    icono: <><circle className="relleno" cx="12" cy="12" r="9" /><circle className="hueco" cx="12" cy="10" r="3" />
      <path className="hueco" d="M6.6 18.2c1.2-2 3.2-3 5.4-3s4.2 1 5.4 3" /></>,
  },
] as const;

/** Qué pestaña enseña que la sección está abierta. La ficha queda en la pestaña desde la que se abrió
 *  (Liga, Privadas o Mías), como en iOS; sin ese dato, en Liga. */
function activaEn(clave: string, ruta: string | null | undefined, origenFicha: string = "liga"): boolean {
  if (ruta?.startsWith("/ficha")) return clave === origenFicha;
  return clave === "crear" ? !!ruta?.startsWith("/crear")
    : clave === "mias" ? !!ruta?.startsWith("/mias")
    : clave === "privadas" ? !!ruta?.startsWith("/privadas")
    : clave === "cuenta" ? !!ruta?.startsWith("/cuenta")
    : clave === "liga" ? ruta === "/liga"
    : false;
}

// Barra contraída o abierta: se recuerda en localStorage y se avisa a quien la pinta en esta pestaña.
const CLAVE_BARRA = "liga-barra";
const oyentesBarra = new Set<() => void>();

function barraContraida(): boolean {
  try { return localStorage.getItem(CLAVE_BARRA) === "contraida"; } catch { return false; }
}

function suscribirBarra(avisar: () => void): () => void {
  oyentesBarra.add(avisar);
  return () => { oyentesBarra.delete(avisar); };
}

function anotarBarra(contraida: boolean): void {
  try { localStorage.setItem(CLAVE_BARRA, contraida ? "contraida" : "abierta"); } catch {}
  oyentesBarra.forEach((avisar) => avisar());
}

/** La pestaña de origen de la ficha, según la vuelta que guardó quien la abrió. */
function origenDeFicha(ruta: string): string {
  const r = leerVolver(ruta.split("/")[2] ?? "")?.ruta ?? "";
  return r.startsWith("/mias") ? "mias" : r.startsWith("/privadas") ? "privadas" : "liga";
}

/** Editar una estrategia es la misma pantalla que crear: la pestaña lo dice. */
function etiquetaDe(clave: string, ruta: string | null | undefined): string {
  return clave === "crear" && !!ruta?.startsWith("/crear/") ? "common_editar" : `common_${clave}`;
}

// Orden de las cuatro pestañas visibles en móvil: la pastilla viaja de una a otra (maqueta v1).
const ORDEN_BARRA = ["liga", "privadas", "crear", "mias", "cuenta"];

/** Posición de la pastilla: cinco pestañas, como la app (Cuenta incluida). */
export function indiceDePestana(clave: string | null): number | null {
  const i = clave === null ? -1 : ORDEN_BARRA.indexOf(clave);
  return i >= 0 ? i : null;
}

type DocumentoConTransicion = Document & { startViewTransition?: (cambio: () => Promise<void>) => unknown };
let terminarCambio: (() => void) | null = null;

/** Cambia de pestaña con transición de vista (maqueta v1): la pastilla viaja y el contenido se funde.
 *  Sin soporte, cambia sin animar. La transición termina cuando la ruta nueva ya está pintada. */
export function navegarConTransicion(href: string, router: { push: (href: string) => void },
  doc: DocumentoConTransicion = document): void {
  if (!doc.startViewTransition) {
    router.push(href);
    return;
  }
  doc.startViewTransition(() => new Promise<void>((resolver) => {
    terminarCambio = resolver;
    router.push(href);
    // Si la ruta nueva no llega (error, o no hay barra que avise), la pantalla no se queda congelada.
    window.setTimeout(() => {
      if (terminarCambio === resolver) { terminarCambio = null; resolver(); }
    }, 1200);
  }));
}

/** Pone fin a la transición en curso. */
export function terminarTransicion(): void {
  const fin = terminarCambio;
  terminarCambio = null;
  fin?.();
}

/** Va en el layout de la liga: cierra la transición en cada cambio de ruta, tenga o no barra. */
export function CierreDeTransicion() {
  const ruta = usePathname();
  useLayoutEffect(() => { terminarTransicion(); }, [ruta]);
  return null;
}

function BarraPestanasInterna() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const rutaActual = usePathname();
  const parametros = useSearchParams();
  // Las pestañas se reconocen por la ruta sin el prefijo de idioma.
  const ruta = rutaActual ? quitarIdioma(rutaActual) : rutaActual;
  // La vista solo se conserva dentro de Mías: en otra página, vista=seguimiento no aplica.
  const hrefMias = ruta === "/mias" && parametros.get("vista") === "seguimiento"
    ? "/mias?vista=seguimiento" : "/mias";
  const hrefDe = (clave: string, href: string) => (clave === "mias" ? hrefMias : href);
  const router = useRouter();
  const { estado, yo, cerrarSesion } = useSesion();
  const panel = yo?.aal2 ? "/admin" : "/cuenta/verificacion?next=/admin";
  // sessionStorage y localStorage solo existen en el navegador: hasta montar, la barra es la de por defecto.
  const montado = useMontado();
  const origenFicha = useMemo(() => (montado && ruta?.startsWith("/ficha") ? origenDeFicha(ruta) : "liga"), [montado, ruta]);
  const indice = indiceDePestana(PESTANAS.find((p) => activaEn(p.clave, ruta, origenFicha))?.clave ?? null);
  const contraida = useSyncExternalStore(suscribirBarra, barraContraida, () => false);

  useEffect(() => {
    if (barraContraida()) document.documentElement.dataset.barra = "contraida";
    else delete document.documentElement.dataset.barra;
    return () => { delete document.documentElement.dataset.barra; };
  }, []);

  const alternar = () => {
    const siguiente = !contraida;
    anotarBarra(siguiente);
    if (siguiente) document.documentElement.dataset.barra = "contraida";
    else delete document.documentElement.dataset.barra;
  };

  // Nada en idle: al montar no se pide la liga entera. Solo al acercar el ratón, enfocar o
  // tocar una pestaña se precarga su ruta y el dato principal que esa pestaña necesita.
  const precargadas = useRef(new Set<string>());
  const alAcercar = (clave: string, href: string) => () => {
    if (precargadas.current.has(clave)) return;
    precargadas.current.add(clave);
    router.prefetch(rutaEnIdioma(href, idioma));
    if (clave === "liga") precargar("portada", getPortada);
    else if (estado !== "dentro") return;
    else if (clave === "privadas") precargar("mis-ligas", misLigas);
    else if (clave === "crear") {
      precargar("catalogo-ampliado", getCatalogoAmpliado);
      precargar("mercado-ampliado", getMercadoAmpliado);
    } else if (clave === "mias") precargar("mis-estrategias", misEstrategias);
  };

  return (
    <nav className={`tabbar${indice === null ? " sin-activa" : ""}`} aria-label={t("common_secciones")}
      style={indice === null ? undefined : ({ "--indice": indice } as CSSProperties)}>
      <span className="barra-pastilla" aria-hidden="true" />
      <div className="barra-marca solo-escritorio">
        {/* Icono local con versión en la URL: se sirve tal cual, sin el optimizador de imágenes. */}
        {contraida ? <Image src="/icon-192.png?v=vennett-12" alt="" width={32} height={32} unoptimized />
          : <Marca className="barra-wordmark" />}
        <button type="button" className="barra-alternar" onClick={alternar}
          aria-label={t(contraida ? "common_barra_expandir" : "common_barra_contraer")}
          aria-expanded={!contraida}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={contraida ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
          </svg>
        </button>
      </div>
      {PESTANAS.map((p) => {
        const activa = activaEn(p.clave, ruta, origenFicha);
        const destino = hrefDe(p.clave, p.href);
        return (
          <Link key={p.clave} href={destino} prefetch={false} aria-current={activa ? "page" : undefined}
            onMouseEnter={alAcercar(p.clave, destino)} onFocus={alAcercar(p.clave, destino)}
            onTouchStart={alAcercar(p.clave, destino)}
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              const plano = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
              if (plano && event.currentTarget.querySelector('[aria-busy="true"]')) {
                event.preventDefault();
                return;
              }
              // Tocar la pestaña activa no anima nada: sigue el enlace normal.
              if (plano && !activa) {
                event.preventDefault();
                navegarConTransicion(rutaEnIdioma(destino, idioma), router);
              }
            }}>
            <EstadoEnlace claseEtiqueta={contraida ? "etiqueta sr-only-escritorio" : "etiqueta"} texto={t(etiquetaDe(p.clave, ruta))} icono={p.icono} />
          </Link>
        );
      })}
      <div className="barra-pie solo-escritorio">
        {estado === "dentro" && <>
          <Campana variante="barra" contraida={contraida} />
          {yo?.admin && <Link className="barra-accion" href={panel}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.6 7.5 9.5 4.4-1.9 7.5-5.1 7.5-9.5V6Z" /><path d="m9 12 2.2 2.2L15.5 10" />
            </svg>
            <span className={contraida ? "sr-only-escritorio" : undefined}>{t("account_panel_control")}</span>
          </Link>}
          <button type="button" className="barra-accion" onClick={() => cerrarSesion()}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" /><path d="M15 8l4 4-4 4M19 12H9" />
            </svg>
            <span className={contraida ? "sr-only-escritorio" : undefined}>{t("account_salir")}</span>
          </button>
        </>}
        {estado === "fuera" && <Link className="barra-accion" href="/entrar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="8" r="3.6" /><path d="M5 20c.6-3.6 3.5-5.6 7-5.6s6.4 2 7 5.6" />
          </svg>
          <span className={contraida ? "sr-only-escritorio" : undefined}>{t("account_entrar")}</span>
        </Link>}
      </div>
    </nav>
  );
}

/** useSearchParams exige un límite Suspense dentro de la propia barra. */
export function BarraPestanas() {
  return (
    <Suspense fallback={null}>
      <BarraPestanasInterna />
    </Suspense>
  );
}
