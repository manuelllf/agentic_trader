// Lógica pura de la gráfica de rendimiento: periodos, normalización a 0 % y ejes.
// Sin React ni formato: todo se prueba en `grafica.test.ts`.

import type { Ficha, RendimientoFicha } from "./api";

export type Periodo = "dia" | "semana" | "mes" | "ano" | "lustro" | "total";
export const PERIODOS: readonly Periodo[] = ["dia", "semana", "mes", "ano", "lustro", "total"];

export type PuntoSerie = RendimientoFicha["serie"][number] & { hora?: string | null };

/** Curva con un punto por jornada, para carteras privadas: solo usa los resultados que ya son públicos. */
export function serieDeJornadas(ficha: Pick<Ficha, "jornadas" | "mercado">): PuntoSerie[] {
  const orden = ficha.jornadas
    .filter((j) => j.dia_base && j.dia_fin)
    .sort((a, b) => (a.dia_base! < b.dia_base! ? -1 : 1));
  const puntos: PuntoSerie[] = [];
  let propio = 1;
  let indice = 1;
  for (const [i, j] of orden.entries()) {
    const viva = i === orden.length - 1 && j.rentabilidad == null ? ficha.mercado : null;
    const rentabilidad = viva ? viva.rentabilidad : j.rentabilidad;
    const sp500 = viva ? viva.sp500 : j.sp500;
    if (rentabilidad == null || sp500 == null) continue;
    if (puntos.length === 0) puntos.push({ dia: j.dia_base!, estrategia: 0, sp500: 0, provisional: false });
    propio *= 1 + Number(rentabilidad) / 100;
    indice *= 1 + Number(sp500) / 100;
    puntos.push({
      dia: viva ? viva.dia : j.dia_fin!, estrategia: (propio - 1) * 100, sp500: (indice - 1) * 100,
      provisional: viva !== null, jornada: j.numero,
    });
  }
  return puntos;
}

/** Retornos diarios que exige la volatilidad anual (el mismo mínimo que el backend). */
export const OBSERVACIONES_MINIMAS = 60;

type Fecha = { y: number; m: number; d: number };

function leerFecha(dia: string): Fecha | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dia);
  if (!m) return null;
  const y = Number(m[1]);
  const mes = Number(m[2]);
  const d = Number(m[3]);
  const prueba = new Date(Date.UTC(y, mes - 1, d));
  if (prueba.getUTCFullYear() !== y || prueba.getUTCMonth() !== mes - 1 || prueba.getUTCDate() !== d) return null;
  return { y, m: mes, d };
}

function escribirFecha(f: Fecha): string {
  const pad = (n: number, ancho = 2) => String(n).padStart(ancho, "0");
  return `${pad(f.y, 4)}-${pad(f.m)}-${pad(f.d)}`;
}

function diasDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

function restarDias(f: Fecha, dias: number): Fecha {
  const t = Date.UTC(f.y, f.m - 1, f.d) - dias * 86_400_000;
  const d = new Date(t);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

function restarMeses(f: Fecha, meses: number): Fecha {
  const total = f.y * 12 + (f.m - 1) - meses;
  const y = Math.floor(total / 12);
  const m = (total % 12 + 12) % 12 + 1;
  return { y, m, d: Math.min(f.d, diasDelMes(y, m)) };
}

function restarAnios(f: Fecha, anios: number): Fecha {
  const y = f.y - anios;
  return { y, m: f.m, d: Math.min(f.d, diasDelMes(y, f.m)) };
}

/** Misma fecha una semana, un mes, un año o un lustro antes; 29-feb cae a 28-feb. */
export function fechaBasePeriodo(dia: string, periodo: Exclude<Periodo, "total">): string {
  const f = leerFecha(dia);
  if (!f) return dia;
  const base = periodo === "dia" ? restarDias(f, 1)
    : periodo === "semana" ? restarDias(f, 7)
    : periodo === "mes" ? restarMeses(f, 1)
    : periodo === "ano" ? restarAnios(f, 1)
    : restarAnios(f, 5);
  return escribirFecha(base);
}

/** Índice del último cierre en la fecha base o antes; 0 si la historia es más corta que el periodo. */
export function inicioVentana<T extends { dia: string }>(puntos: readonly T[], periodo: Periodo): number {
  if (puntos.length === 0 || periodo === "total") return 0;
  const base = fechaBasePeriodo(puntos[puntos.length - 1]!.dia, periodo);
  let inicio = -1;
  for (let i = 0; i < puntos.length; i += 1) {
    if (puntos[i]!.dia <= base) inicio = i;
    else break;
  }
  return inicio < 0 ? 0 : inicio;
}

/** Recorta por calendario; si la cosa es más joven que el periodo devuelve la historia entera. */
export function recorteCalendario<T extends { dia: string }>(puntos: readonly T[], periodo: Periodo): T[] {
  if (puntos.length < 2) return [];
  return puntos.slice(inicioVentana(puntos, periodo));
}

/** Recorta la serie al periodo y rebasa las dos curvas a 0 % en su primer punto. */
export function ventana(serie: readonly PuntoSerie[], periodo: Periodo): PuntoSerie[] {
  const tramo = recorteCalendario(serie, periodo);
  if (tramo.length < 2) return [];
  const e0 = 1 + tramo[0]!.estrategia / 100;
  const s0 = 1 + tramo[0]!.sp500 / 100;
  return tramo.map((p) => ({
    ...p,
    estrategia: ((1 + p.estrategia / 100) / e0 - 1) * 100,
    sp500: ((1 + p.sp500 / 100) / s0 - 1) * 100,
  }));
}

export type RespuestaDia = {
  d?: readonly string[];
  t?: readonly string[];
  e?: readonly string[];
  s?: readonly string[];
};

/** Convierte la curva intradía de la estrategia (porcentajes en texto, "" = desconocido) en puntos. */
export function puntosDia(respuesta: RespuestaDia): PuntoSerie[] {
  const d = Array.isArray(respuesta.d) ? respuesta.d : [];
  const t = Array.isArray(respuesta.t) ? respuesta.t : [];
  const e = Array.isArray(respuesta.e) ? respuesta.e : [];
  const s = Array.isArray(respuesta.s) ? respuesta.s : [];
  const n = Math.min(d.length, e.length, s.length);
  const crudos: PuntoSerie[] = [];
  for (let i = 0; i < n; i += 1) {
    const fecha = d[i];
    const ev = e[i];
    const sv = s[i];
    if (!fecha || ev == null || ev === "" || sv == null || sv === "") continue;
    const en = Number(ev);
    const sn = Number(sv);
    if (!Number.isFinite(en) || !Number.isFinite(sn)) continue;
    const hora = t[i]?.trim();
    crudos.push({
      dia: fecha,
      ...(hora ? { hora } : {}),
      estrategia: en,
      sp500: sn,
      provisional: true,
      salto: false,
    });
  }
  if (crudos.length < 2) return crudos;
  const e0 = 1 + crudos[0]!.estrategia / 100;
  const s0 = 1 + crudos[0]!.sp500 / 100;
  return crudos.map((p) => ({
    ...p,
    estrategia: ((1 + p.estrategia / 100) / e0 - 1) * 100,
    sp500: ((1 + p.sp500 / 100) / s0 - 1) * 100,
  }));
}

/** Peor caída desde un máximo, como fracción negativa (−0,028 = −2,8 %). */
export function caidaMaxima(puntos: PuntoSerie[]): number {
  let pico = 0;
  let peor = 0;
  for (const p of puntos) {
    pico = Math.max(pico, p.estrategia);
    peor = Math.min(peor, (1 + p.estrategia / 100) / (1 + pico / 100) - 1);
  }
  return peor;
}

/** Retornos diarios que se pueden contar: los saltos (días sin cierre) no lo son. */
export function observaciones(puntos: PuntoSerie[]): number {
  return puntos.slice(1).filter((p) => !p.salto).length;
}

/** Índices (dentro de la ventana) donde empieza una jornada distinta de la anterior. */
export function inicios(puntos: PuntoSerie[]): { indice: number; jornada: number }[] {
  const salida: { indice: number; jornada: number }[] = [];
  puntos.forEach((p, i) => {
    if (i > 0 && p.jornada != null && puntos[i - 1].jornada !== p.jornada) {
      salida.push({ indice: i, jornada: p.jornada });
    }
  });
  return salida;
}

// Solo pasos que se escriben exactos con 0 o 1 decimal: la etiqueta nunca redondea una marca.
const PASOS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

/** Decimales con los que se escriben las marcas de un eje: 1 bajo el punto, 0 desde él. */
export function decimalesDeTicks(ticks: number[]): number {
  return ticks.length > 1 && Math.abs(ticks[1] - ticks[0]) < 1 ? 1 : 0;
}

/** Marcas redondas que cubren todo el rango y el 0 %: la primera ≤ mínimo y la última ≥ máximo. */
export function ticksLimpios(minimo: number, maximo: number): number[] {
  const lo = Math.min(minimo, 0);
  const hi = Math.max(maximo, 0);
  const holgura = (hi - lo) * 0.08 || 1;
  const paso = PASOS.find((p) => p >= (hi - lo + 2 * holgura) / 4) ?? 100;
  const ticks: number[] = [];
  let v = Math.floor((lo - holgura) / paso) * paso;
  do {
    ticks.push(Math.round(v * 1e6) / 1e6);
    v += paso;
  } while (ticks[ticks.length - 1] < hi + holgura - 1e-9);
  return ticks;
}

/** Punto más cercano a una coordenada x, dentro de `[izquierda, izquierda + ancho]`. */
export function indiceCercano(x: number, izquierda: number, ancho: number, n: number): number {
  if (n <= 1) return 0;
  const k = Math.round(((x - izquierda) * (n - 1)) / ancho);
  return Math.max(0, Math.min(n - 1, k));
}
