// Lógica pura de la gráfica de rendimiento: periodos, normalización a 0 % y cursor.
import type { PuntoSerie } from "./tipos";

export type Periodo = "dia" | "semana" | "mes" | "jornada" | "total";
export const PERIODOS: Periodo[] = ["dia", "semana", "mes", "jornada", "total"];

/** Retornos diarios mínimos para volatilidad anual, igual que en web y backend. */
export const OBSERVACIONES_MINIMAS = 60;

const SESIONES: Record<"dia" | "semana" | "mes", number> = { dia: 1, semana: 5, mes: 21 };

export function inicioPeriodo(serie: PuntoSerie[], periodo: Periodo): number | null {
  const n = serie.length;
  if (periodo === "total") return n >= 2 ? 0 : null;
  if (periodo === "jornada") {
    const ultima = serie[n - 1]?.jornada;
    if (ultima == null) return null;
    const inicio = serie.findIndex((p) => p.jornada === ultima);
    return inicio > 0 && inicio < n - 1 ? inicio : null;
  }
  const inicio = n - 1 - SESIONES[periodo];
  return inicio >= 0 ? inicio : null;
}

export function periodosDisponibles(serie: PuntoSerie[]): Record<Periodo, boolean> {
  return Object.fromEntries(
    PERIODOS.map((p) => [p, inicioPeriodo(serie, p) !== null]),
  ) as Record<Periodo, boolean>;
}

/** Recorta la serie al periodo y rebasa ambas curvas a 0 % en el primer punto. */
export function ventana(serie: PuntoSerie[], periodo: Periodo): PuntoSerie[] {
  const inicio = inicioPeriodo(serie, periodo);
  if (inicio === null) return [];
  const tramo = serie.slice(inicio);
  const primero = tramo[0];
  if (!primero) return [];
  const e0 = 1 + primero.estrategia / 100;
  const s0 = 1 + primero.sp500 / 100;
  return tramo.map((p) => ({
    ...p,
    estrategia: ((1 + p.estrategia / 100) / e0 - 1) * 100,
    sp500: ((1 + p.sp500 / 100) / s0 - 1) * 100,
  }));
}

/** Punto más cercano a una coordenada x dentro de [izquierda, izquierda + ancho]. */
export function indiceCercano(x: number, izquierda: number, ancho: number, n: number): number {
  if (n <= 1 || ancho <= 0 || !Number.isFinite(x)) return 0;
  const k = Math.round(((x - izquierda) * (n - 1)) / ancho);
  return Math.max(0, Math.min(n - 1, k));
}
