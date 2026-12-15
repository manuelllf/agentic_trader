// Funciones puras de las cinco calculadoras sin datos externos (maqueta: docs/liguilla/publica/calculos.js).
// No validan rangos de formulario: propagan la aritmética estándar (NaN, Infinity) igual que la maqueta.

export const MESES_MAXIMO = 1200;

export interface EntradaInteresCompuesto {
  capital?: number;
  aporte?: number;
  tasaAnual?: number;
  anios?: number;
}

export interface FilaInteresCompuesto {
  anio: number;
  saldo: number;
  aportado: number;
}

export interface ResultadoInteresCompuesto {
  final: number;
  aportado: number;
  intereses: number;
  filas: FilaInteresCompuesto[];
}

export interface EntradaMesesHastaObjetivo {
  capital?: number;
  aporte?: number;
  tasaAnual?: number;
  objetivo: number;
}

export interface EntradaAporteNecesario {
  capital?: number;
  tasaAnual?: number;
  anios: number;
  objetivo: number;
}

export interface EntradaRentabilidadAnualizada {
  inicial: number;
  final: number;
  anios: number;
}

export interface EntradaObjetivoFire {
  gastoMensual: number;
  retirada: number;
}

export interface EntradaComisionesFondos {
  capital?: number;
  aporte?: number;
  tasaAnual?: number;
  anios?: number;
  comisionA: number;
  comisionB: number;
}

export interface ResultadoComisionesFondos {
  fondoA: ResultadoInteresCompuesto;
  fondoB: ResultadoInteresCompuesto;
  coste: number;
}

// Convierte una tasa anual efectiva en la mensual equivalente: (1 + tasa)^(1/12) - 1.
export function mensual(tasaAnual: number): number {
  return tasaAnual === 0 ? 0 : Math.pow(1 + tasaAnual, 1 / 12) - 1;
}

// Aportación al final de cada mes; redondea `anios * 12` al entero más cercano como la maqueta.
export function interesCompuesto({
  capital = 0,
  aporte = 0,
  tasaAnual = 0,
  anios = 0,
}: EntradaInteresCompuesto): ResultadoInteresCompuesto {
  const i = mensual(tasaAnual);
  const meses = Math.round(anios * 12);
  let saldo = capital;
  const filas: FilaInteresCompuesto[] = [];
  for (let m = 1; m <= meses; m++) {
    saldo = saldo * (1 + i) + aporte;
    if (m % 12 === 0) {
      filas.push({ anio: m / 12, saldo, aportado: capital + aporte * m });
    }
  }
  const aportado = capital + aporte * meses;
  return { final: saldo, aportado, intereses: saldo - aportado, filas };
}

// Meses enteros hasta alcanzar el objetivo; 0 si ya se cumple y null si no llega en 100 años.
export function mesesHastaObjetivo({
  capital = 0,
  aporte = 0,
  tasaAnual = 0,
  objetivo,
}: EntradaMesesHastaObjetivo): number | null {
  if (capital >= objetivo) return 0;
  const i = mensual(tasaAnual);
  let saldo = capital;
  for (let m = 1; m <= MESES_MAXIMO; m++) {
    saldo = saldo * (1 + i) + aporte;
    if (saldo >= objetivo) return m;
  }
  return null;
}

// Aportación mensual sin redondear (la vista aplica Math.ceil); redondea `anios * 12` a meses enteros.
export function aporteNecesario({
  capital = 0,
  tasaAnual = 0,
  anios,
  objetivo,
}: EntradaAporteNecesario): number {
  const n = Math.round(anios * 12);
  const i = mensual(tasaAnual);
  const crecido = capital * Math.pow(1 + i, n);
  const falta = objetivo - crecido;
  if (falta <= 0) return 0;
  return i === 0 ? falta / n : (falta * i) / (Math.pow(1 + i, n) - 1);
}

// Rentabilidad anual equivalente (CAGR): (final / inicial)^(1 / anios) - 1.
export function rentabilidadAnualizada({
  inicial,
  final,
  anios,
}: EntradaRentabilidadAnualizada): number {
  return Math.pow(final / inicial, 1 / anios) - 1;
}

// Capital necesario según la regla de retirada: gasto anual dividido entre la tasa de retirada.
export function objetivoFire({ gastoMensual, retirada }: EntradaObjetivoFire): number {
  return (gastoMensual * 12) / retirada;
}

// Compara dos fondos restando cada comisión a la tasa anual; `coste` es lo que A deja de ganar frente a B.
export function comisionesFondos({
  capital = 0,
  aporte = 0,
  tasaAnual = 0,
  anios = 0,
  comisionA,
  comisionB,
}: EntradaComisionesFondos): ResultadoComisionesFondos {
  const fondoA = interesCompuesto({ capital, aporte, tasaAnual: tasaAnual - comisionA, anios });
  const fondoB = interesCompuesto({ capital, aporte, tasaAnual: tasaAnual - comisionB, anios });
  return { fondoA, fondoB, coste: fondoB.final - fondoA.final };
}

// Descuenta la inflación anual mediante Fisher: (1 + nominal) / (1 + inflacion) - 1.
export function tasaReal(tasaNominal: number, inflacionAnual: number): number {
  return (1 + tasaNominal) / (1 + inflacionAnual) - 1;
}

// Lleva un importe futuro a euros de hoy descontando la inflación anual compuesta.
export function valorPresente(importe: number, inflacionAnual: number, anios: number): number {
  return importe / Math.pow(1 + inflacionAnual, anios);
}

// Lee un número escrito como en `idioma`: es usa punto de miles y coma decimal; en, al revés. El
// separador de miles solo cuenta si agrupa de tres en tres desde 1 a 999 («1.000»); si no, el
// único separador se lee como decimal («0.005», «12.5»): así un TER de 0,005 no pasa a ser 5.
export function leerNumero(texto: string | number, idioma: "es" | "en" = "es"): number | null {
  if (typeof texto === "number") return Number.isFinite(texto) ? texto : null;
  const limpio = texto.trim().replace(/\s/g, "");
  if (limpio === "") return null;
  const [miles, decimal] = idioma === "es" ? [".", ","] : [",", "."];
  const grupos = new RegExp(`^-?[1-9]\\d{0,2}(\\${miles}\\d{3})+$`);
  const [entera, ...resto] = limpio.split(decimal);
  if (resto.length > 1) return null;
  let s = limpio;
  if (grupos.test(entera)) s = [entera.split(miles).join(""), ...resto].join(decimal);
  else if (entera.includes(miles)) {
    // Un único «punto» fuera de grupos de tres es un decimal; no admite nada más.
    if (resto.length > 0 || entera.split(miles).length !== 2) return null;
    s = entera.replace(miles, decimal);
  }
  s = s.replace(decimal, ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}
