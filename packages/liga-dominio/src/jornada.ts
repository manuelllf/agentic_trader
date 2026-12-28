/** Cierres de una jornada (por defecto la última), desde su base: el punto que la abre ya lleva su
 *  número. Se busca desde el final porque los números se repiten de una temporada a otra. */
export function tramoJornada<P extends { jornada?: number | null }>(
  serie: readonly P[],
  numero: number | null | undefined = serie[serie.length - 1]?.jornada,
): P[] {
  if (numero == null) return [];
  let fin = serie.length - 1;
  while (fin >= 0 && serie[fin]?.jornada !== numero) fin--;
  if (fin < 0) return [];
  let inicio = fin;
  while (inicio > 0 && serie[inicio - 1]?.jornada === numero) inicio--;
  // Si no es la última, su cierre final es la base de la siguiente.
  return serie.slice(inicio, fin + 2);
}
