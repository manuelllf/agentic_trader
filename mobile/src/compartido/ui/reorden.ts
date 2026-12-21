// Plan del reorden animado: las filas comunes se deslizan de su y anterior a la nueva.
// Las alturas son las medidas en pantalla; la de las filas nuevas se estima con el defecto.

export const DURACION_REORDEN_MS = 260;

export type PosicionFila = { clave: string; y: number; alto: number };

export type Movimiento = { clave: string; desde: number; entra: boolean };

export type PlanReorden = { movimientos: Movimiento[]; salientes: PosicionFila[] };

export function planReorden(
  previas: PosicionFila[],
  nuevasClaves: readonly string[],
  altoPorDefecto: number,
  desplazamientoActual: ReadonlyMap<string, number>,
): PlanReorden {
  const previasPorClave = new Map(previas.map((f) => [f.clave, f]));
  const nuevas = new Set(nuevasClaves);
  const movimientos: Movimiento[] = [];
  let yNueva = 0;
  for (const clave of nuevasClaves) {
    const previa = previasPorClave.get(clave);
    const alto = previa?.alto ?? altoPorDefecto;
    if (previa) {
      const visual = previa.y + (desplazamientoActual.get(clave) ?? 0);
      movimientos.push({ clave, desde: visual - yNueva, entra: false });
    } else {
      movimientos.push({ clave, desde: 0, entra: true });
    }
    yNueva += alto;
  }
  return {
    movimientos,
    salientes: previas.filter((f) => !nuevas.has(f.clave)),
  };
}

/** Altura media de las filas medidas, para estimar las que entran; 66 si aún no hay medidas. */
export function altoMedio(medidas: Iterable<PosicionFila>): number {
  let total = 0;
  let n = 0;
  for (const m of medidas) {
    total += m.alto;
    n += 1;
  }
  return n > 0 ? total / n : 66;
}
