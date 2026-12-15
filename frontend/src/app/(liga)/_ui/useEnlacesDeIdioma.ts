"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { enlacesDeIdioma, type Locale } from "@/i18n/locale";

const sinSuscripcion = () => () => {};
// La consulta solo existe en el navegador: en el servidor y al hidratar va vacía y se completa después.
const consultaActual = () => window.location.search;

/** Las dos versiones de la página actual, conservando la consulta (el token de baja del boletín, por ejemplo). */
export function useEnlacesDeIdioma(): Record<Locale, string> {
  const pathname = usePathname() ?? "/";
  const consulta = useSyncExternalStore(sinSuscripcion, consultaActual, () => "");
  const { es, en } = enlacesDeIdioma(pathname);
  return { es: `${es}${consulta}`, en: `${en}${consulta}` };
}
