import type { ReactNode } from "react";
import Link from "next/link";
import "@/app/(blog)/_blog/blog.css";
import type { Locale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { LINKEDIN_AUTOR } from "@/lib/sitio";

// Nombre del autor con su LinkedIn, las dos palabras que llevan a Quiénes somos y a la política editorial, ya en la ruta del idioma.
export function enlacesFirma(idioma: Locale) {
  const nombre = (texto: ReactNode) => <a href={LINKEDIN_AUTOR} target="_blank" rel="me noopener noreferrer">{texto}</a>;
  const quienes = (texto: ReactNode) => <Link href={rutaEnIdioma("/quienes-somos", idioma)}>{texto}</Link>;
  const politica = (texto: ReactNode) => <Link href={rutaEnIdioma("/politica-editorial", idioma)}>{texto}</Link>;
  return { nombre, quienes, politica };
}

export default function FirmaAutor({ children }: { children: ReactNode }) {
  return <p className="firma-autor">{children}</p>;
}
