// Rutas con versión Markdown (.md): calculadoras, guías de Aprender y artículos del Boletín.
const PATRON_MARKDOWN = /^(?:\/en)?\/(calculadoras(?:\/[a-z0-9-]+)?|aprender\/[a-z0-9-]+|blog\/[^/]+)\.md$/;

/** Devuelve la ruta interna `/md/...` si el pathname pide una versión Markdown, o null. */
export function destinoMarkdown(pathname: string): string | null {
  const match = PATRON_MARKDOWN.exec(pathname);
  return match ? `/md/${match[1]}` : null;
}
