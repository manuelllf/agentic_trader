import type { ReglaElegida } from "./tipos";

/** Estado inicial opcional que se pasa al abrir la pantalla completa /estudio desde Crear. */
export type EntradaEstudio = {
  idea?: string;
  reglas?: ReglaElegida[];
  pesos?: Record<string, number>;
  n_empresas?: number;
  reparto?: string;
  max_por_sector?: number;
  nombres?: Record<string, string>;
  desdeCero?: boolean;
};

let pendiente: EntradaEstudio | null = null;

/** Guarda el estado inicial antes de navegar a /estudio. */
export function establecerEntradaEstudio(entrada: EntradaEstudio): void {
  pendiente = entrada;
}

/** Lee y limpia el estado inicial al montar /estudio. */
export function consumirEntradaEstudio(): EntradaEstudio | null {
  const actual = pendiente;
  pendiente = null;
  return actual;
}
