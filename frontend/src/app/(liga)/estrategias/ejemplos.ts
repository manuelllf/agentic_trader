// Ejemplos ilustrativos de "Cómo le iría" (maqueta v31): cifras inventadas, no salen de la liga.
// Cada serie es la rentabilidad acumulada (%) y el S&P 500 termina siempre en el mismo 9,3 %.

// Criba de ejemplo, solo si la API de la portada no responde: recuentos y nombres inventados, con su etiqueta visible.
export const CRIBA_TOTAL_EJEMPLO = 5692;
export const CRIBA_PASAN_EJEMPLO: Record<string, number> = {
  calidad: 412, dividendo: 298, crecimiento: 533, maduros: 611, balance: 357, castigadas: 128, pequenas: 741,
};
export const CRIBA_NOTAS_EJEMPLO: readonly number[] = [90, 87, 84, 81, 78, 75, 72, 69, 66, 63];

export type EjemploResultado = {
  rentabilidad: number;
  riesgo: number;
  alfa: number;
  /** Va por delante del S&P 500 (zona rellena) o por detrás (zona rayada). */
  delante: boolean;
  estrategia: readonly number[];
  sp: readonly number[];
};

export const EJEMPLOS: Record<string, EjemploResultado> = {
  alpha: {
    rentabilidad: 14.2, riesgo: 12.1, alfa: 4.9, delante: true,
    estrategia: [0, 1.3, 2.4, 4.3, 4.1, 6, 7.3, 8.5, 8.3, 10.5, 11.2, 12.6, 13, 14.2],
    sp: [0, 0.8, 2.1, 2.5, 3, 4.2, 3.8, 4.5, 5.8, 6.2, 7.6, 7.9, 8.6, 9.3],
  },
  calidad: {
    rentabilidad: 12.4, riesgo: 11.8, alfa: 3.1, delante: true,
    estrategia: [0, 1.1, 2.5, 3.8, 4.5, 4.8, 4.7, 8.1, 7, 8.2, 9.4, 10.5, 11.7, 12.4],
    sp: [0, 0.9, 2, 2.2, 3.2, 3.4, 4.7, 4.2, 5.8, 6.4, 6.7, 8.3, 8.8, 9.3],
  },
  maduros: {
    rentabilidad: 6.1, riesgo: 7.4, alfa: -3.2, delante: false,
    estrategia: [0, 0.8, 1.1, 2.1, 1.6, 1.7, 2.7, 3.7, 4.6, 4.6, 5, 5.5, 5.6, 6.1],
    sp: [0, 1, 1.4, 2.8, 3.4, 3.7, 4.9, 5.5, 5, 6.7, 7.5, 8, 8.8, 9.3],
  },
  dividendo: {
    rentabilidad: 7.9, riesgo: 8.6, alfa: -1.4, delante: false,
    estrategia: [0, 0.7, 1.3, 1.7, 2.7, 3.9, 2.7, 5.1, 5.2, 6.4, 5.7, 7.2, 7.5, 7.9],
    sp: [0, 1.1, 1.3, 3.1, 3.8, 3, 5.4, 6.1, 5.3, 7.5, 7.2, 8, 8.7, 9.3],
  },
  crecimiento: {
    rentabilidad: 15.2, riesgo: 16.9, alfa: 5.9, delante: true,
    estrategia: [0, 1.4, 3.1, 3.7, 5, 7.5, 7, 10, 9, 10.6, 11.3, 12.8, 14.2, 15.2],
    sp: [0, 0.8, 2.1, 3, 3.2, 4.3, 3.9, 4.6, 5.6, 7, 7, 8.4, 8.5, 9.3],
  },
  balance: {
    rentabilidad: 9.8, riesgo: 10.2, alfa: 0.5, delante: true,
    estrategia: [0, 1, 2.2, 2.2, 3.1, 3.5, 3.7, 4.4, 6.8, 7.4, 7.8, 8.2, 9.2, 9.8],
    sp: [0, 0.9, 1.9, 2.8, 2.7, 3, 4.9, 4.3, 5.8, 7.4, 7.8, 7.7, 8.5, 9.3],
  },
  castigadas: {
    rentabilidad: -3.1, riesgo: 18.4, alfa: -12.4, delante: false,
    estrategia: [0, -0.4, -0.3, -1, -1.6, -1.9, -1.5, -2, -1.7, -2.4, -2.8, -2.5, -3, -3.1],
    sp: [0, 0.9, 2, 2.8, 3.6, 3.8, 5.4, 5.4, 5.1, 6.6, 6.8, 8.4, 8.9, 9.3],
  },
  pequenas: {
    rentabilidad: 11.3, riesgo: 19.5, alfa: 2, delante: true,
    estrategia: [0, 1.1, 2.3, 2.9, 4.3, 5.7, 6.9, 7.6, 8.2, 7.4, 8.3, 9.6, 10.6, 11.3],
    sp: [0, 0.8, 2.1, 2.5, 3, 4.2, 3.8, 4.5, 5.8, 6.2, 7.6, 7.9, 8.6, 9.3],
  },
};
