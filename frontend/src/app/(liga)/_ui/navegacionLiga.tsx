"use client";

import { useLocale } from "next-intl";
import { useEffect, useMemo, useRef, useSyncExternalStore, type MouseEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMontado } from "@/lib/montado";
import { normalizeLocale } from "@/i18n/locale";
import { partir, quitarIdioma, rutaEnIdioma } from "@/i18n/rutas";
import { useSesion } from "../_sesion/SesionContext";
import {
  getCatalogoAmpliado, getMercadoAmpliado, getPortada, misEstrategias, misLigas,
} from "@/lib/liga/api";
import { precargar } from "@/lib/liga/cache";
import { leerVolver } from "@/lib/liga/volver";

// Iconos de la app (SF Symbols): `relleno` se pinta lleno en la pestaña activa y `hueco` va en el color del fondo.
export const PESTANAS = [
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
export function activaEn(clave: string, ruta: string | null | undefined, origenFicha: string = "liga"): boolean {
  if (ruta?.startsWith("/ficha")) return clave === origenFicha;
  return clave === "crear" ? !!ruta?.startsWith("/crear")
    : clave === "mias" ? !!ruta?.startsWith("/mias")
    : clave === "privadas" ? !!ruta?.startsWith("/privadas")
    : clave === "cuenta" ? !!ruta?.startsWith("/cuenta")
    : clave === "liga" ? ruta === "/liga"
    : false;
}

/** La pestaña de origen de la ficha, según la vuelta que guardó quien la abrió. */
export function origenDeFicha(ruta: string): string {
  const r = leerVolver(ruta.split("/")[2] ?? "")?.ruta ?? "";
  return r.startsWith("/mias") ? "mias" : r.startsWith("/privadas") ? "privadas" : "liga";
}

/** Editar una estrategia es la misma pantalla que crear: la pestaña lo dice. */
export function etiquetaDe(clave: string, ruta: string | null | undefined): string {
  return clave === "crear" && !!ruta?.startsWith("/crear/") ? "common_editar" : `common_${clave}`;
}

// Orden de las cinco pestañas: la pastilla de la barra móvil viaja de una a otra, como en la app.
const ORDEN_BARRA = ["liga", "privadas", "crear", "mias", "cuenta"];

/** Posición de la pastilla: cinco pestañas, como la app (Cuenta incluida). */
export function indiceDePestana(clave: string | null): number | null {
  const i = clave === null ? -1 : ORDEN_BARRA.indexOf(clave);
  return i >= 0 ? i : null;
}

type TransicionVista = { finished?: Promise<unknown> } | undefined;
type DocumentoConTransicion = Document & { startViewTransition?: (cambio: () => Promise<void>) => TransicionVista };
let terminarCambio: (() => void) | null = null;

/** Cambia de pestaña con transición de vista (maqueta v1): la pastilla viaja y el contenido se funde.
 *  Sin soporte, cambia sin animar. La transición termina cuando la ruta nueva ya está pintada. */
export function navegarConTransicion(href: string, router: { push: (href: string) => void },
  doc: DocumentoConTransicion = document, limpiarPendiente?: () => void): TransicionVista {
  if (!doc.startViewTransition) {
    router.push(href);
    return undefined;
  }
  // El pendiente se apaga antes de la foto antigua de la transición, no en un efecto posterior.
  limpiarPendiente?.();
  return doc.startViewTransition(() => new Promise<void>((resolver) => {
    terminarCambio = resolver;
    router.push(href);
    // Si la ruta nueva no llega (error, o no hay barra que avise), la pantalla no se queda congelada.
    window.setTimeout(() => {
      if (terminarCambio === resolver) { terminarCambio = null; resolver(); }
    }, 1200);
  }));
}

let cambioEnCurso = 0;

/** Cambio entre pestañas: marca en <html> hacia qué lado se va (y desde dónde viaja la pastilla)
 *  solo mientras dura. Las reglas están en liga.css, bajo `data-cambio`. */
export function cambiarDePestana(desde: number | null, hasta: number | null,
  navegar: () => TransicionVista): void {
  const raiz = document.documentElement;
  const turno = ++cambioEnCurso;
  raiz.dataset.cambio = desde !== null && hasta !== null && hasta < desde ? "atras" : "adelante";
  raiz.style.setProperty("--cambio-y", `${-window.scrollY}px`);
  if (desde !== null) raiz.style.setProperty("--cambio-desde", String(desde));
  const limpiar = () => {
    if (turno !== cambioEnCurso) return;
    delete raiz.dataset.cambio;
    raiz.style.removeProperty("--cambio-y");
    raiz.style.removeProperty("--cambio-desde");
  };
  const fin = navegar()?.finished;
  if (fin) fin.then(limpiar, limpiar);
  else limpiar();
}

/** Pone fin a la transición en curso. */
export function terminarTransicion(): void {
  const fin = terminarCambio;
  terminarCambio = null;
  fin?.();
}

// El clic con transición intercepta el enlace y empuja la ruta a mano, así que el pendiente de
// Next nunca se enciende: este destino en curso es el que enciende `aria-busy` y frena el segundo clic.
let destinoPendiente: string | null = null;
const oyentesPendiente = new Set<() => void>();
let temporizadorPendiente: ReturnType<typeof setTimeout> | null = null;

function suscribirPendiente(avisar: () => void): () => void {
  oyentesPendiente.add(avisar);
  return () => { oyentesPendiente.delete(avisar); };
}

/** Solo pruebas: el destino en curso es de módulo y no debe pasar de una a otra. */
export function reiniciarPendienteParaPruebas(): void {
  marcarPendiente(null);
}

function marcarPendiente(destino: string | null): void {
  destinoPendiente = destino;
  if (temporizadorPendiente !== null) {
    clearTimeout(temporizadorPendiente);
    temporizadorPendiente = null;
  }
  if (destino !== null) {
    temporizadorPendiente = setTimeout(() => marcarPendiente(null), 4000);
  }
  oyentesPendiente.forEach((avisar) => avisar());
}

/** True si la ruta actual es la raíz de la sección destino (sin idioma ni query). */
function esRaizSeccion(rutaActual: string | null, destino: string): boolean {
  if (!rutaActual) return false;
  const [rutaDestino] = partir(destino);
  const limpiar = (r: string) => {
    const sinIdioma = quitarIdioma(r);
    return sinIdioma.length > 1 ? sinIdioma.replace(/\/+$/, "") : sinIdioma;
  };
  return limpiar(rutaActual) === limpiar(rutaDestino);
}

/** Ruta, destino de Mías, origen de la ficha, precarga al acercarse y clic con transición,
 *  compartidos por la barra móvil y el menú lateral de escritorio. */
export function useNavegacionLiga() {
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const rutaActual = usePathname();
  const parametros = useSearchParams();
  // Las pestañas se reconocen por la ruta sin el prefijo de idioma.
  const ruta = rutaActual ? quitarIdioma(rutaActual) : rutaActual;
  const busqueda = parametros.toString();
  // La vista solo se conserva dentro de Mías: en otra página, vista=seguimiento no aplica.
  const hrefMias = ruta === "/mias" && parametros.get("vista") === "seguimiento"
    ? "/mias?vista=seguimiento" : "/mias";
  const hrefDe = (clave: string, href: string) => (clave === "mias" ? hrefMias : href);
  const router = useRouter();
  const { estado } = useSesion();
  // sessionStorage solo existe en el navegador: hasta montar, el origen es Liga por defecto.
  const montado = useMontado();
  const origenFicha = useMemo(() => (montado && ruta?.startsWith("/ficha") ? origenDeFicha(ruta) : "liga"), [montado, ruta]);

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

  const pendiente = useSyncExternalStore(suscribirPendiente, () => destinoPendiente, () => null);
  const pendienteDe = (destino: string) => pendiente === destino;

  // Cualquier cambio de ruta o de búsqueda apaga el pendiente, también el atrás del navegador.
  useEffect(() => {
    if (destinoPendiente !== null) marcarPendiente(null);
  }, [ruta, busqueda]);

  const alClicar = (destino: string, activa: boolean) => (event: MouseEvent<HTMLAnchorElement>) => {
    const plano = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (plano && (destinoPendiente === destino || event.currentTarget.querySelector('[aria-busy="true"]'))) {
      event.preventDefault();
      return;
    }
    // Tocar la pestana activa en su raiz sube arriba; en una subpantalla vuelve a la raiz.
    if (plano && activa && esRaizSeccion(ruta, destino)) {
      event.preventDefault();
      window.scrollTo(0, 0);
      return;
    }
    if (plano) {
      event.preventDefault();
      marcarPendiente(destino);
      const origen = PESTANAS.find((p) => activaEn(p.clave, ruta, origenFicha))?.clave ?? null;
      const llegada = PESTANAS.find((p) => hrefDe(p.clave, p.href) === destino)?.clave ?? null;
      cambiarDePestana(indiceDePestana(origen), indiceDePestana(llegada), () =>
        navegarConTransicion(rutaEnIdioma(destino, idioma), router, document, () => marcarPendiente(null)));
    }
  };

  return { idioma, ruta, busqueda, hrefMias, hrefDe, origenFicha, alAcercar, alClicar, pendienteDe };
}
