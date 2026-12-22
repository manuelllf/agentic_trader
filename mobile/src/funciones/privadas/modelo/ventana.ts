/** Página válida entre 0 y la última (la última es «Otra liga» cuando hay ligas). */
export function paginaSeguraDe(pagina: number, totalPaginas: number): number {
  return Math.max(0, Math.min(pagina, Math.max(0, totalPaginas - 1)));
}

/** Ligas a pedir: solo la activa y la siguiente; en «Otra liga» ninguna. */
export function ligasEnVentana(ids: readonly string[], pagina: number): string[] {
  if (pagina < 0 || pagina >= ids.length) return [];
  const siguiente = ids[pagina + 1];
  return siguiente ? [ids[pagina]!, siguiente] : [ids[pagina]!];
}

/** Se monta la activa, la siguiente y cualquiera ya cargada; el resto deja un hueco ligero hasta llegar. */
export function debeMontar(indice: number, pagina: number, cargada: boolean): boolean {
  return cargada || indice === pagina || indice === pagina + 1;
}
