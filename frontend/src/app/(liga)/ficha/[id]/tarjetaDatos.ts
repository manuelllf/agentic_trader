import type { Locale } from "@/i18n/locale";
import type { Ficha } from "@/lib/liga/api";
import { porcentaje, signo } from "@vennett/liga-dominio";

export type TemaTarjeta = "petrol" | "paper";
export type ModoTarjeta = "semana" | "temporada";

export type PuntoTarjeta = {
  estrategia: number;
  sp500: number;
};

export type DatoTarjeta = {
  etiqueta: string;
  valor: string;
};

export type DatosTarjeta = {
  nombre: string;
  periodo: string;
  principal: number;
  principalTexto: string;
  sp: number | null;
  spTexto: string | null;
  diff: number | null;
  diffTexto: string | null;
  diffSub: string | null;
  etiquetaCartera: string;
  puntos: PuntoTarjeta[];
  stats: [DatoTarjeta, DatoTarjeta, DatoTarjeta];
  tickers: string;
  dominio: string;
};

type Traductor = (clave: string, valores?: Record<string, string | number>) => string;

const ESPACIO_DURO = "\u00A0";

function serieDisponible(ficha: Ficha) {
  const r = ficha.rendimiento;
  if (!r || r.estado === "privado" || r.estado === "sin_datos") return [];
  return r.serie ?? [];
}

function resueltasDe(ficha: Ficha) {
  return [...ficha.jornadas]
    .sort((a, b) => a.numero - b.numero)
    .filter((j) => j.rentabilidad !== null);
}

/** Devuelve los modos compartibles disponibles para esta ficha (vacío si aún no tiene resultados). */
export function modosDisponibles(ficha: Ficha): ModoTarjeta[] {
  const modos: ModoTarjeta[] = [];
  const resueltas = resueltasDe(ficha);
  const serie = serieDisponible(ficha);

  const tieneSemana = ficha.mercado?.rentabilidad != null || resueltas.length > 0;
  const tieneTemporada = serie.length >= 2 || resueltas.length >= 2;

  if (tieneSemana) modos.push("semana");
  if (tieneTemporada) modos.push("temporada");
  return modos;
}

export function puedeCompartirFicha(ficha: Ficha): boolean {
  return modosDisponibles(ficha).length > 0;
}

/** Acumula las jornadas cerradas cuando no hay serie diaria disponible. */
function serieDesdeJornadas(resueltas: Ficha["jornadas"]): PuntoTarjeta[] {
  if (resueltas.length < 2) return [];
  let e = 1;
  let s = 1;
  const puntos: PuntoTarjeta[] = [{ estrategia: 0, sp500: 0 }];
  for (const j of resueltas) {
    if (j.rentabilidad == null) continue;
    e *= 1 + j.rentabilidad / 100;
    s *= 1 + (j.sp500 ?? 0) / 100;
    puntos.push({ estrategia: (e - 1) * 100, sp500: (s - 1) * 100 });
  }
  return puntos;
}

/** Rebasea un tramo de la serie diaria para que empiece en 0 % y termine reflejando el periodo. */
function rebasear(tramo: { estrategia: number; sp500: number }[]): PuntoTarjeta[] {
  if (tramo.length < 2) return [];
  const baseE = 1 + tramo[0].estrategia / 100;
  const baseS = 1 + tramo[0].sp500 / 100;
  if (baseE <= 0 || baseS <= 0) return [];
  return tramo.map((p) => ({
    estrategia: ((1 + p.estrategia / 100) / baseE - 1) * 100,
    sp500: ((1 + p.sp500 / 100) / baseS - 1) * 100,
  }));
}

function puntosSemana(ficha: Ficha, rondaObjetivo: number | null): PuntoTarjeta[] {
  const serie = serieDisponible(ficha);
  if (serie.length < 2) return [];
  if (rondaObjetivo != null) {
    const deJornada = serie.filter((p) => p.jornada === rondaObjetivo);
    if (deJornada.length >= 2) {
      const idxInicio = serie.indexOf(deJornada[0]);
      const tramo = idxInicio > 0 ? [serie[idxInicio - 1], ...deJornada] : deJornada;
      return rebasear(tramo);
    }
  }
  const cola = serie.slice(-6);
  return rebasear(cola);
}

function puntosTemporada(ficha: Ficha, resueltas: Ficha["jornadas"]): PuntoTarjeta[] {
  const serie = serieDisponible(ficha);
  if (serie.length >= 2) {
    const maxPuntos = 40;
    if (serie.length <= maxPuntos) {
      return serie.map((p) => ({ estrategia: p.estrategia, sp500: p.sp500 }));
    }
    const paso = (serie.length - 1) / (maxPuntos - 1);
    const muestreados: PuntoTarjeta[] = [];
    for (let i = 0; i < maxPuntos; i++) {
      const p = serie[Math.round(i * paso)];
      muestreados.push({ estrategia: p.estrategia, sp500: p.sp500 });
    }
    return muestreados;
  }
  return serieDesdeJornadas(resueltas);
}

export function extraerDatosTarjeta(
  ficha: Ficha,
  modo: ModoTarjeta,
  locale: Locale,
  t: Traductor,
): DatosTarjeta | null {
  const resueltas = resueltasDe(ficha);
  const serie = serieDisponible(ficha);
  const ultima = ficha.jornadas.length ? ficha.jornadas[ficha.jornadas.length - 1] : null;
  const cerrada = resueltas.length ? resueltas[resueltas.length - 1] : null;
  const batidas = resueltas.filter((j) => j.rentabilidad != null && j.sp500 != null && j.rentabilidad > j.sp500).length;
  const puntosTotales = resueltas.reduce((acc, j) => acc + (j.puntos ?? 0), 0);
  const nReglas = ficha.receta?.reglas.length ?? null;
  const nPosiciones = ficha.posiciones.length;
  const tickers = ficha.posiciones.slice(0, 5).map((p) => p.ticker).join(" · ");

  const etiquetaCartera = ficha.es_dueno ? t("ficha_tarjeta_tu_cartera") : t("ficha_tarjeta_cartera");

  if (modo === "temporada") {
    const puntos = puntosTemporada(ficha, resueltas);
    if (puntos.length < 2) return null;
    const fin = puntos[puntos.length - 1];
    const principal = fin.estrategia;
    const sp = fin.sp500;
    const diff = principal - sp;

    const periodo = resueltas.length > 0
      ? t("ficha_tarjeta_periodo_temp", { count: resueltas.length })
      : t("ficha_tarjeta_temporada");

    const stat1: DatoTarjeta = resueltas.length > 0
      ? { etiqueta: t("ficha_tarjeta_batidas"), valor: t("ficha_tarjeta_de", { a: batidas, b: resueltas.length }) }
      : { etiqueta: t("ficha_tarjeta_sp"), valor: porcentaje(sp, 1, locale) };

    const stat2: DatoTarjeta = nReglas != null
      ? { etiqueta: t("ficha_tarjeta_reglas"), valor: t("ficha_tarjeta_filtros", { count: nReglas }) }
      : { etiqueta: t("ficha_tarjeta_puntos"), valor: t("ficha_tarjeta_pts", { count: puntosTotales }) };

    const stat3: DatoTarjeta = nPosiciones > 0
      ? { etiqueta: t("ficha_tarjeta_cartera"), valor: t("ficha_tarjeta_empresas", { count: nPosiciones }) }
      : { etiqueta: t("ficha_tarjeta_puntos"), valor: t("ficha_tarjeta_pts", { count: puntosTotales }) };

    return {
      nombre: ficha.nombre,
      periodo,
      principal,
      principalTexto: porcentaje(principal, 1, locale),
      sp,
      spTexto: porcentaje(sp, 1, locale),
      diff,
      diffTexto: `${signo(diff, 1, locale)}${ESPACIO_DURO}pp`,
      diffSub: diff >= 0 ? t("ficha_tarjeta_sobre_sp") : t("ficha_tarjeta_frente_sp"),
      etiquetaCartera,
      puntos,
      stats: [stat1, stat2, stat3],
      tickers: tickers || (ficha.autor ?? ""),
      dominio: "vennett.app",
    };
  }

  // Modo semana: mercado en curso o última jornada cerrada
  const enVivo = ficha.mercado?.rentabilidad != null;
  const principal = enVivo ? (ficha.mercado!.rentabilidad as number) : cerrada?.rentabilidad ?? null;
  if (principal == null) return null;

  const sp = enVivo ? ficha.mercado!.sp500 : cerrada?.sp500 ?? null;
  const diff = sp == null ? null : enVivo && ficha.mercado!.diferencia != null ? ficha.mercado!.diferencia : principal - sp;
  const numJornada = enVivo ? (ultima?.numero ?? cerrada?.numero ?? 1) : (cerrada?.numero ?? 1);
  const periodo = enVivo
    ? t("ficha_tarjeta_periodo_vivo", { round: numJornada })
    : t("ficha_jornada", { round: numJornada });

  const puntos = puntosSemana(ficha, numJornada);
  const totalTemp = serie.length > 0 ? serie[serie.length - 1].estrategia : null;

  const stat1: DatoTarjeta = totalTemp != null
    ? { etiqueta: t("ficha_tarjeta_temporada"), valor: porcentaje(totalTemp, 1, locale) }
    : sp != null
      ? { etiqueta: t("ficha_tarjeta_sp"), valor: porcentaje(sp, 1, locale) }
      : { etiqueta: t("ficha_tarjeta_cartera"), valor: t("ficha_tarjeta_empresas", { count: nPosiciones }) };

  const stat2: DatoTarjeta = resueltas.length > 0
    ? { etiqueta: t("ficha_tarjeta_batidas"), valor: t("ficha_tarjeta_de", { a: batidas, b: resueltas.length }) }
    : nReglas != null
      ? { etiqueta: t("ficha_tarjeta_reglas"), valor: t("ficha_tarjeta_filtros", { count: nReglas }) }
      : { etiqueta: t("ficha_tarjeta_cartera"), valor: t("ficha_tarjeta_empresas", { count: nPosiciones }) };

  const puntosJornada = !enVivo && cerrada?.puntos != null ? cerrada.puntos : null;
  const stat3: DatoTarjeta = puntosJornada != null
    ? { etiqueta: t("ficha_tarjeta_puntos"), valor: `+${puntosJornada} pts` }
    : resueltas.length > 0
      ? { etiqueta: t("ficha_tarjeta_puntos"), valor: t("ficha_tarjeta_pts", { count: puntosTotales }) }
      : { etiqueta: t("ficha_tarjeta_cartera"), valor: t("ficha_tarjeta_empresas", { count: nPosiciones }) };

  return {
    nombre: ficha.nombre,
    periodo,
    principal,
    principalTexto: porcentaje(principal, 1, locale),
    sp,
    spTexto: sp != null ? porcentaje(sp, 1, locale) : null,
    diff,
    diffTexto: diff != null ? `${signo(diff, 1, locale)}${ESPACIO_DURO}pp` : null,
    diffSub: diff == null ? null : diff >= 0 ? t("ficha_tarjeta_sobre_sp") : t("ficha_tarjeta_frente_sp"),
    etiquetaCartera,
    puntos,
    stats: [stat1, stat2, stat3],
    tickers: tickers || (ficha.autor ?? ""),
    dominio: "vennett.app",
  };
}
