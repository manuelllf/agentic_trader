// Valores de arranque de cada calculadora. Fuera de los componentes de cliente para que el
// servidor los use al pintar el ejemplo resuelto (importarlos de un módulo cliente da una referencia).

export const INICIO_INTERES = {
  capital: 0,
  aporte: 1000,
  tasa: 7,
  anios: 20,
  inflacion: 2.5,
} as const;

export const INICIO_OBJETIVO = {
  objetivo: 100000,
  anios: 15,
  capital: 5000,
  tasa: 6,
  inflacion: 2.5,
} as const;

export const INICIO_FIRE = {
  gasto: 2000,
  retirada: 4,
  capital: 10000,
  aporte: 1000,
  tasa: 7,
  inflacion: 2.5,
} as const;

export const INICIO_COMISIONES = {
  capital: 0,
  aporte: 500,
  tasa: 7,
  anios: 25,
  inflacion: 2.5,
  comA: 1.5,
  comB: 0.2,
} as const;

export const INICIO_RENTABILIDAD = {
  inicial: 10000,
  final: 18000,
  anios: 7,
  inflacion: 2.5,
} as const;
