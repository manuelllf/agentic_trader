// Señal en memoria para saltar a una liga concreta tras crear, unirse o abrir un enlace profundo.
type Escucha = (id: string) => void;

let pendiente: string | null = null;
const escuchas = new Set<Escucha>();

/** Marca una liga como destino del paginador de Privadas y avisa si ya está montado. */
export function enfocarLigaPrivada(id: string): void {
  pendiente = id;
  for (const fn of escuchas) fn(id);
}

/** Consume el destino pendiente (si lo hay) para no repetir el salto al volver a la pestaña. */
export function tomarLigaPendiente(): string | null {
  const actual = pendiente;
  pendiente = null;
  return actual;
}

/** Se suscribe a saltos de liga desde hojas modales. */
export function suscribirLigaDestino(fn: Escucha): () => void {
  escuchas.add(fn);
  return () => {
    escuchas.delete(fn);
  };
}
