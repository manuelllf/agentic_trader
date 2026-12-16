const SUBEN = 3;
const BAJAN = 2;

/** Con más de cinco empresas, las tres que más suman y las dos que más restan; el resto, desplegable. */
export function filasVisibles<T>(filas: readonly T[], todas: boolean): T[] {
  if (todas || filas.length <= SUBEN + BAJAN) return [...filas];
  return [...filas.slice(0, SUBEN), ...filas.slice(-BAJAN)];
}

export const hayPlegable = (n: number) => n > SUBEN + BAJAN;
