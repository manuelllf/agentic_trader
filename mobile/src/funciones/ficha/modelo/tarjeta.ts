import { porcentaje, signo } from "@vennett/liga-dominio";
import type { FichaApi, MercadoFicha, PuntoSerie, RendimientoFicha } from "./tipos";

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
type Locale = "es" | "en";

const ESPACIO_DURO = "\u00A0";

function num(v: number | string | null | undefined): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function rendimientoDe(ficha: FichaApi): RendimientoFicha | null {
  return (ficha.rendimiento ?? null) as RendimientoFicha | null;
}

function mercadoDe(ficha: FichaApi): MercadoFicha | null {
  return (ficha.mercado ?? null) as MercadoFicha | null;
}

function serieDisponible(ficha: FichaApi): PuntoSerie[] {
  const r = rendimientoDe(ficha);
  if (!r || r.estado === "privado" || r.estado === "sin_datos") return [];
  return r.serie ?? [];
}

function resueltasDe(ficha: FichaApi) {
  return [...(ficha.jornadas ?? [])]
    .sort((a, b) => a.numero - b.numero)
    .filter((j) => num(j.rentabilidad) !== null);
}

/** Devuelve los modos compartibles disponibles para esta ficha (vacío si aún no tiene resultados). */
export function modosDisponibles(ficha: FichaApi): ModoTarjeta[] {
  const modos: ModoTarjeta[] = [];
  const resueltas = resueltasDe(ficha);
  const serie = serieDisponible(ficha);
  const mercado = mercadoDe(ficha);

  const tieneSemana = num(mercado?.rentabilidad) !== null || resueltas.length > 0;
  const tieneTemporada = serie.length >= 2 || resueltas.length >= 2;

  if (tieneSemana) modos.push("semana");
  if (tieneTemporada) modos.push("temporada");
  return modos;
}

export function puedeCompartirFicha(ficha: FichaApi): boolean {
  return modosDisponibles(ficha).length > 0;
}

function serieDesdeJornadas(resueltas: NonNullable<FichaApi["jornadas"]>): PuntoTarjeta[] {
  if (resueltas.length < 2) return [];
  let e = 1;
  let s = 1;
  const puntos: PuntoTarjeta[] = [{ estrategia: 0, sp500: 0 }];
  for (const j of resueltas) {
    const r = num(j.rentabilidad);
    if (r === null) continue;
    const sp = num(j.sp500) ?? 0;
    e *= 1 + r / 100;
    s *= 1 + sp / 100;
    puntos.push({ estrategia: (e - 1) * 100, sp500: (s - 1) * 100 });
  }
  return puntos;
}

function rebasear(tramo: { estrategia: number; sp500: number }[]): PuntoTarjeta[] {
  const primero = tramo[0];
  if (tramo.length < 2 || !primero) return [];
  const baseE = 1 + primero.estrategia / 100;
  const baseS = 1 + primero.sp500 / 100;
  if (baseE <= 0 || baseS <= 0) return [];
  return tramo.map((p) => ({
    estrategia: ((1 + p.estrategia / 100) / baseE - 1) * 100,
    sp500: ((1 + p.sp500 / 100) / baseS - 1) * 100,
  }));
}

function puntosSemana(ficha: FichaApi, rondaObjetivo: number | null): PuntoTarjeta[] {
  const serie = serieDisponible(ficha);
  if (serie.length < 2) return [];
  if (rondaObjetivo != null) {
    const deJornada = serie.filter((p) => p.jornada === rondaObjetivo);
    const primero = deJornada[0];
    if (deJornada.length >= 2 && primero) {
      const idxInicio = serie.indexOf(primero);
      const anterior = idxInicio > 0 ? serie[idxInicio - 1] : undefined;
      const tramo = anterior ? [anterior, ...deJornada] : deJornada;
      return rebasear(tramo);
    }
  }
  return rebasear(serie.slice(-6));
}

function puntosTemporada(ficha: FichaApi, resueltas: NonNullable<FichaApi["jornadas"]>): PuntoTarjeta[] {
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
      if (p) muestreados.push({ estrategia: p.estrategia, sp500: p.sp500 });
    }
    return muestreados;
  }
  return serieDesdeJornadas(resueltas);
}

export function coordenadasGrafica(puntos: PuntoTarjeta[], ancho: number, alto: number) {
  const padY = 10;
  let min = 0;
  let max = 0;
  for (const p of puntos) {
    if (p.estrategia < min) min = p.estrategia;
    if (p.estrategia > max) max = p.estrategia;
    if (p.sp500 < min) min = p.sp500;
    if (p.sp500 > max) max = p.sp500;
  }
  const rango = Math.max(max - min, 0.5);
  const yDe = (v: number) => padY + ((max - v) / rango) * (alto - padY * 2);
  const pasoX = puntos.length > 1 ? ancho / (puntos.length - 1) : ancho;

  const est = puntos.map((p, i) => ({ x: i * pasoX, y: yDe(p.estrategia) }));
  const sp = puntos.map((p, i) => ({ x: i * pasoX, y: yDe(p.sp500) }));
  return { est, sp, yCero: yDe(0) };
}

export function nombreArchivoTarjeta(nombre: string): string {
  const limpio = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `vennett-${limpio || "estrategia"}.png`;
}

export function recortarTexto(texto: string, maxChars: number): string {
  if (texto.length <= maxChars) return texto;
  return `${texto.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

export function extraerDatosTarjeta(
  ficha: FichaApi,
  modo: ModoTarjeta,
  locale: Locale,
  t: Traductor,
): DatosTarjeta | null {
  const jornadas = ficha.jornadas ?? [];
  const resueltas = resueltasDe(ficha);
  const serie = serieDisponible(ficha);
  const mercado = mercadoDe(ficha);
  const ultima = jornadas.length ? jornadas[jornadas.length - 1] : null;
  const cerrada = resueltas.length ? resueltas[resueltas.length - 1] : null;
  const batidas = resueltas.filter((j) => {
    const r = num(j.rentabilidad);
    const sp = num(j.sp500);
    return r !== null && sp !== null && r > sp;
  }).length;
  const puntosTotales = resueltas.reduce((acc, j) => acc + (num(j.puntos) ?? 0), 0);
  const nReglas = ficha.receta?.reglas?.length ?? null;
  const posiciones = ficha.posiciones ?? [];
  const nPosiciones = posiciones.length;
  const tickers = posiciones.slice(0, 5).map((p) => p.ticker).join(" · ");
  const etiquetaCartera = ficha.es_dueno ? t("ficha_tarjeta_tu_cartera") : t("ficha_tarjeta_cartera");

  if (modo === "temporada") {
    const puntos = puntosTemporada(ficha, resueltas);
    const fin = puntos[puntos.length - 1];
    if (puntos.length < 2 || !fin) return null;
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

  const rentVivo = num(mercado?.rentabilidad);
  const enVivo = rentVivo !== null;
  const principal = enVivo ? rentVivo : num(cerrada?.rentabilidad);
  if (principal === null) return null;

  const sp = enVivo ? num(mercado?.sp500) : num(cerrada?.sp500);
  const difVivo = num(mercado?.diferencia);
  const diff = sp === null ? null : enVivo && difVivo !== null ? difVivo : principal - sp;
  const numJornada = enVivo ? (ultima?.numero ?? cerrada?.numero ?? 1) : (cerrada?.numero ?? 1);
  const periodo = enVivo
    ? t("ficha_tarjeta_periodo_vivo", { round: numJornada })
    : t("ficha_jornada", { round: numJornada });

  const puntos = puntosSemana(ficha, numJornada);
  const ultimoSerie = serie[serie.length - 1];
  const totalTemp = ultimoSerie ? ultimoSerie.estrategia : null;

  const stat1: DatoTarjeta = totalTemp !== null
    ? { etiqueta: t("ficha_tarjeta_temporada"), valor: porcentaje(totalTemp, 1, locale) }
    : sp !== null
      ? { etiqueta: t("ficha_tarjeta_sp"), valor: porcentaje(sp, 1, locale) }
      : { etiqueta: t("ficha_tarjeta_cartera"), valor: t("ficha_tarjeta_empresas", { count: nPosiciones }) };

  const stat2: DatoTarjeta = resueltas.length > 0
    ? { etiqueta: t("ficha_tarjeta_batidas"), valor: t("ficha_tarjeta_de", { a: batidas, b: resueltas.length }) }
    : nReglas != null
      ? { etiqueta: t("ficha_tarjeta_reglas"), valor: t("ficha_tarjeta_filtros", { count: nReglas }) }
      : { etiqueta: t("ficha_tarjeta_cartera"), valor: t("ficha_tarjeta_empresas", { count: nPosiciones }) };

  const puntosJornada = !enVivo ? num(cerrada?.puntos) : null;
  const stat3: DatoTarjeta = puntosJornada !== null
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
    spTexto: sp !== null ? porcentaje(sp, 1, locale) : null,
    diff,
    diffTexto: diff !== null ? `${signo(diff, 1, locale)}${ESPACIO_DURO}pp` : null,
    diffSub: diff === null ? null : diff >= 0 ? t("ficha_tarjeta_sobre_sp") : t("ficha_tarjeta_frente_sp"),
    etiquetaCartera,
    puntos,
    stats: [stat1, stat2, stat3],
    tickers: tickers || (ficha.autor ?? ""),
    dominio: "vennett.app",
  };
}
