import type { PeriodoMias, PuntoSerie } from "./tipos";

export type PuntoRebasado = {
  e: number;
  s: number;
  dia: string;
  jornada: number | null;
};

export type DatosCurva = {
  caminoPropia: string;
  caminoArea: string;
  caminoSp: string;
  /** Posición vertical del punto final de la estrategia (0 a 100 %). */
  yPropiaPct: number;
  /** Posición vertical del punto final del S&P (0 a 100 %). */
  ySpPct: number;
  /** Posición vertical de la etiqueta propia tras separar si se pisan (0 a 100 %). */
  etiqPropiaPct: number;
  /** Posición vertical de la etiqueta S&P tras separar si se pisan (0 a 100 %). */
  etiqSpPct: number;
  finalPropia: number;
  finalSp: number;
  diferencia: number;
};

const MARGEN = 14;
const SEPARACION_MIN_PCT = 17;

/** Rebasea una serie al inicio del tramo elegido («T» total o «J» última semana/jornada). */
export function tramoSerie(serie: readonly PuntoSerie[], periodo: PeriodoMias): PuntoRebasado[] {
  if (serie.length < 2) return [];

  let corte: readonly PuntoSerie[] = serie;
  if (periodo === "J") {
    const jornadas = serie.map((p) => p.jornada).filter((j): j is number => typeof j === "number");
    if (jornadas.length > 0) {
      const ultima = Math.max(...jornadas);
      const primerIdx = serie.findIndex((p) => p.jornada === ultima);
      // Incluye el cierre anterior como base 0 de la jornada cuando existe.
      const desde = primerIdx > 0 ? primerIdx - 1 : Math.max(0, serie.length - 6);
      corte = serie.slice(desde);
    } else {
      corte = serie.slice(Math.max(0, serie.length - 6));
    }
  }

  if (corte.length < 2) return [];
  const base = corte[0]!;
  const baseE = 1 + base.estrategia / 100;
  const baseS = 1 + base.sp500 / 100;
  if (baseE <= 0 || baseS <= 0) return [];

  return corte.map((p) => ({
    e: ((1 + p.estrategia / 100) / baseE - 1) * 100,
    s: ((1 + p.sp500 / 100) / baseS - 1) * 100,
    dia: p.dia,
    jornada: p.jornada ?? null,
  }));
}

/** Genera un trazo SVG suave (Catmull-Rom con tensión 7), calcado a `curva()` de la maqueta. */
export function trazoCurva(
  valores: readonly number[],
  ancho: number,
  alto: number,
  min: number,
  max: number,
  margen = MARGEN,
): string {
  if (valores.length < 2) return "";
  const rango = max - min || 1;
  const puntos = valores.map((v, i) => [
    (i * ancho) / (valores.length - 1),
    margen + ((max - v) * (alto - 2 * margen)) / rango,
  ] as const);

  const en = (i: number) => puntos[Math.max(0, Math.min(puntos.length - 1, i))]!;

  return puntos
    .map(([x, y], i) => {
      if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const a = en(i - 2);
      const b = en(i - 1);
      const d = en(i + 1);
      const t = 7;
      const c1x = b[0] + (x - a[0]) / t;
      const c1y = b[1] + (y - a[1]) / t;
      const c2x = x - (d[0] - b[0]) / t;
      const c2y = y - (d[1] - b[1]) / t;
      return `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join("");
}

/** Separa dos etiquetas verticales en porcentaje si quedan a menos de `minGap` de distancia. */
export function separarEtiquetas(
  yPropiaPct: number,
  ySpPct: number,
  minGap = SEPARACION_MIN_PCT,
): [number, number] {
  let ye = yPropiaPct;
  let ys = ySpPct;
  if (Math.abs(ye - ys) < minGap) {
    const medio = (ye + ys) / 2;
    const signo = ye <= ys ? 1 : -1;
    ye = medio - (minGap / 2) * signo;
    ys = medio + (minGap / 2) * signo;
  }
  const acotar = (v: number) => Math.max(7, Math.min(93, v));
  return [acotar(ye), acotar(ys)];
}

/** Calcula los caminos SVG y posiciones de etiquetas para `trazo()` de Mías. */
export function calcularCurva(
  puntos: readonly PuntoRebasado[],
  ancho = 390,
  alto = 200,
): DatosCurva | null {
  if (puntos.length < 2) return null;
  const ys = puntos.flatMap((p) => [p.e, p.s]);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const rango = max - min || 1;

  const caminoPropia = trazoCurva(
    puntos.map((p) => p.e),
    ancho,
    alto,
    min,
    max,
    MARGEN,
  );
  const caminoSp = trazoCurva(
    puntos.map((p) => p.s),
    ancho,
    alto,
    min,
    max,
    MARGEN,
  );
  const caminoArea = `${caminoPropia}L${ancho} ${alto}L0 ${alto}Z`;

  const ultimo = puntos[puntos.length - 1]!;
  const yPct = (v: number) => ((MARGEN + ((max - v) * (alto - 2 * MARGEN)) / rango) * 100) / alto;
  const yPropiaPct = yPct(ultimo.e);
  const ySpPct = yPct(ultimo.s);
  const [etiqPropiaPct, etiqSpPct] = separarEtiquetas(yPropiaPct, ySpPct);

  return {
    caminoPropia,
    caminoArea,
    caminoSp,
    yPropiaPct,
    ySpPct,
    etiqPropiaPct,
    etiqSpPct,
    finalPropia: ultimo.e,
    finalSp: ultimo.s,
    diferencia: ultimo.e - ultimo.s,
  };
}
