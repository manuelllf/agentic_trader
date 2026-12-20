import { quitarIdioma } from "@/i18n/rutas";

// Rutas con versión Markdown (.md): calculadoras, guías de Aprender y artículos del Boletín.
const PATRON_MARKDOWN = /^\/(calculadoras(?:\/[a-z0-9-]+)?|aprender\/[a-z0-9-]+|blog\/[^/]+)\.md$/;

/** Devuelve la ruta interna `/md/...` si el pathname pide una versión Markdown, o null. */
export function destinoMarkdown(pathname: string): string | null {
  const match = PATRON_MARKDOWN.exec(quitarIdioma(pathname));
  return match ? `/md/${match[1]}` : null;
}
