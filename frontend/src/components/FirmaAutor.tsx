import type { ReactNode } from "react";
import Link from "next/link";
import "@/app/(blog)/_blog/blog.css";
import type { Locale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { AUTOR_PUBLICO, LINKEDIN_AUTOR, LINK_X_AUTOR } from "@/lib/sitio";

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

export type TextosAutor = {
  rol: string; linkedin: string; x: string; quienes: string; etiqueta: string;
};

// Ficha de autor de las páginas de la casa: medallón de iniciales, sin foto, y perfiles públicos.
export function AutorBloque({ idioma, textos }: { idioma: Locale; textos: TextosAutor }) {
  return <aside className="autor-bloque" aria-label={textos.etiqueta}>
    <span className="autor-medallon" aria-hidden="true">ML</span>
    <div className="autor-datos">
      <p className="autor-nombre"><strong>{AUTOR_PUBLICO}</strong> <span>{textos.rol}</span></p>
      <p className="autor-enlaces">
        <a href={LINKEDIN_AUTOR} target="_blank" rel="me noopener noreferrer">{textos.linkedin}</a>
        <a href={LINK_X_AUTOR} target="_blank" rel="me noopener noreferrer">{textos.x}</a>
        <Link href={rutaEnIdioma("/quienes-somos", idioma)}>{textos.quienes}</Link>
      </p>
    </div>
  </aside>;
}
