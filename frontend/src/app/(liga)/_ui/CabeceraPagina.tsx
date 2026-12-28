"use client";

// Cabecera de las páginas de lectura y producto (maqueta Páginas v1): chevron con el título de donde vienes; si se llega
// por un enlace de fuera, la cabecera de las pestañas («⋯» o Entrar, y la campana). `RecordarOrigen` va en el layout.
// Las páginas públicas no la pintan: llevan la cabecera de todo el sitio (CabeceraPublicaLiga, en el layout).

import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { limpiarHojasHuerfanas } from "@/lib/liga/capas";
import { anotarTitulo, cambioDeRuta, marcarOrigenHistorial, origenEn, pilaGuardada } from "@/lib/liga/origen";
import { Sesion } from "../_sesion/Sesion";
import { CabeceraApp } from "./CabeceraApp";
import { conMarcoPublico } from "./enlacesPublicos";

// La pila de sesión no avisa de sus cambios: se lee en cada render, que es cuando hace falta.
const sinSuscripcion = () => () => {};

/** Anota cada cambio de ruta de la liga (y el título cuando ya está puesto) para saber de dónde se viene. */
export function RecordarOrigen() {
  const pathname = usePathname();
  const anteriorRef = useRef<string | null>(null);
  useEffect(() => {
    queueMicrotask(limpiarHojasHuerfanas);
  }, []);
  useEffect(() => {
    if (!pathname) return;
    if (anteriorRef.current && anteriorRef.current !== pathname) {
      marcarOrigenHistorial(anteriorRef.current);
    }
    anteriorRef.current = pathname;
    cambioDeRuta(pathname);
    const id = window.setTimeout(() => anotarTitulo(pathname, document.title), 400);
    return () => window.clearTimeout(id);
  }, [pathname]);
  return null;
}

export function CabeceraPagina({ titulo, derecha }: { titulo: string; derecha?: ReactNode }) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  // sessionStorage solo existe en el navegador: en el servidor y en la hidratación la pila es null (sin chevron).
  const pila = useSyncExternalStore(sinSuscripcion, pilaGuardada, () => null);
  const origen = useMemo(() => (pathname ? origenEn(pila, pathname) : null), [pila, pathname]);
  if (pathname && conMarcoPublico(pathname)) return null;
  const cabecera = !origen
    ? <CabeceraApp titulo={titulo} derecha={derecha} comoTitulo="p" />
    : <CabeceraApp
      sinCampana
      comoTitulo="p"
      titulo={titulo}
      volver={{
        etiqueta: t("account_volver_aria", { destino: origen.titulo }),
        onClick: () => router.back(),
        className: "cu-atras",
        texto: origen.titulo,
      }}
      derecha={derecha ?? <Sesion />}
    />;
  return cabecera;
}
