export type Locale = "es" | "en";

/** Zona en la que la liga muestra sus horas (cierres, cortes, bolsa). */
export const ZONA_LIGA = "America/New_York";

function localeTag(locale: Locale): "es-ES" | "en-US" {
  return locale === "en" ? "en-US" : "es-ES";
}

/** Hora «HH:mm» (24 h) de un instante, en la zona de la liga. */
export function horaLiga(valor: Date | string): string {
  const d = typeof valor === "string" ? new Date(valor) : valor;
  return new Intl.DateTimeFormat("en-GB", { timeZone: ZONA_LIGA, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(d);
}

/** Un plazo que acaba a medianoche se enseña como las 23:59 del día anterior: «viernes a las 00:00» se lee como la noche del viernes.
 * Con `zona`, la medianoche se juzga en esa zona; sin ella, en la local. Solo cambia el texto mostrado, nunca el instante. */
export function finDePlazo(iso: string, zona?: string): string {
  const d = new Date(iso);
  if (zona === undefined) {
    return d.getHours() === 0 && d.getMinutes() === 0 ? new Date(d.getTime() - 60_000).toISOString() : iso;
  }
  try {
    const partes = new Intl.DateTimeFormat("en-GB", { timeZone: zona, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d);
    const hora = Number(partes.find((p) => p.type === "hour")?.value);
    const minuto = Number(partes.find((p) => p.type === "minute")?.value);
    return hora === 0 && minuto === 0 ? new Date(d.getTime() - 60_000).toISOString() : iso;
  } catch {
    return iso;
  }
}

/** Día de Nueva York (AAAA-MM-DD) de un instante: el de bolsa, no el del navegador. */
export function diaNuevaYork(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_LIGA, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(ahora);
  const obtener = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${obtener("year")}-${obtener("month")}-${obtener("day")}`;
}

/** Último momento para apuntarse a una jornada: las 09:00 de Nueva York de su día de inicio
 * (`diaInicio` en AAAA-MM-DD de Nueva York), en ISO. El ajuste por horario de verano se hace
 * tanteando en UTC y leyendo la hora de Nueva York de ese instante. */
export function plazoInscripcion(diaInicio: string): string {
  const [anio = 0, mes = 1, dia = 1] = diaInicio.slice(0, 10).split("-").map(Number);
  let instante = Date.UTC(anio, mes - 1, dia, 14, 0);
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONA_LIGA, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instante));
  const hora = Number(partes.find((p) => p.type === "hour")?.value);
  const minuto = Number(partes.find((p) => p.type === "minute")?.value);
  instante -= ((hora * 60 + minuto) - 9 * 60) * 60_000;
  return new Date(instante).toISOString();
}

type JornadaParaEntrada = {
  numero: number;
  dia_inicio: string;
  cierre_inscripcion: string;
  estado: string;
};

/** Jornada en la que entra una estrategia nueva ahora: la formada si sigue antes de las 09:00 NY
 *  de su día de inicio; si no, la siguiente programada. */
export function jornadaDeEntrada<J extends JornadaParaEntrada>(
  portada: { en_juego?: J | null; proxima?: J | null } | null | undefined,
  ahora: Date | number = Date.now(),
): J | null {
  if (!portada) return null;
  const instante = typeof ahora === "number" ? ahora : ahora.getTime();
  const viva = portada.en_juego;
  if (
    viva
    && viva.estado === "formada"
    && new Date(viva.cierre_inscripcion).getTime() <= instante
    && instante < new Date(plazoInscripcion(viva.dia_inicio)).getTime()
  ) {
    return viva;
  }
  return portada.proxima ?? null;
}

/** Una jornada que abre el día `diaInicio` (AAAA-MM-DD de Nueva York) ya empezó a las 9:30 de allí. */
export function jornadaEmpezada(diaInicio: string, ahora: Date = new Date()): boolean {
  const hoy = diaNuevaYork(ahora);
  if (hoy !== diaInicio) return hoy > diaInicio;
  const [hora = 0, minuto = 0] = horaLiga(ahora).split(":").map(Number);
  return hora > 9 || (hora === 9 && minuto >= 30);
}

// Formato de números y fechas de la liguilla, en español (DESIGN.md §10). Puerto de las
// funciones `sign`/`pct`/`eur`/`num`/`dec` de docs/maqueta-liguilla-b.html a TypeScript tipado.

const MENOS = "−"; // signo menos tipográfico, no el guion ASCII
const ESPACIO_DURO = " ";

/**
 * Redondea al alza en magnitud (ROUND_HALF_UP sobre el valor absoluto), no al par más
 * cercano: 0,55 → 0,6 y −0,05 → −0,1. `toPrecision` limpia antes el ruido de la coma
 * flotante (0.55 se guarda como 0.550000000000000044...) para que los empates no bajen.
 */
function redondeoMedioArriba(valor: number, decimales: number): number {
  // FastAPI serializa Decimal como texto; normaliza antes de decidir signo y cero.
  valor = Number(valor);
  if (!Number.isFinite(valor)) return valor;
  const factor = 10 ** decimales;
  const escalado = Number((Math.abs(valor) * factor).toPrecision(12));
  const entero = Math.round(escalado);
  return valor < 0 && entero !== 0 ? -entero / factor : entero / factor;
}

/** Clase semántica de color para un valor con signo: nunca es el único indicio (el signo
 * y el "0,0" siempre acompañan), pero sirve para pintar `.up`/`.dn`/`.fl`. */
export function claseSigno(valor: number, decimales = 1): "up" | "dn" | "fl" {
  const r = redondeoMedioArriba(valor, decimales);
  return r > 0 ? "up" : r < 0 ? "dn" : "fl";
}

/** Número con signo explícito, coma decimal y el menos tipográfico. El cero no lleva signo. */
export function signo(valor: number, decimales = 1, locale: Locale = "es"): string {
  const r = redondeoMedioArriba(valor, decimales);
  const texto = Math.abs(r).toFixed(decimales).replace(".", locale === "en" ? "." : ",");
  if (r === 0) return texto;
  return (r > 0 ? "+" : MENOS) + texto;
}

/** Porcentaje con signo, 1 decimal por defecto y espacio duro antes de «%» (DESIGN.md §10). */
export function porcentaje(valor: number, decimales = 1, locale: Locale = "es"): string {
  return signo(valor, decimales, locale) + ESPACIO_DURO + "%";
}

/**
 * Diferencia en puntos porcentuales (p. ej. «vs S&P»). Se formatea igual que un porcentaje
 * con «%»: el glosario prohíbe escribir la abreviatura «p. p.» en la interfaz (DESIGN.md §10).
 */
export const diferenciaPuntos = porcentaje;

/** «3,1 pp sobre el S&P»: la diferencia con el índice dicha con palabras, para que no haya que restar. */
export function fraseVsIndice(
  t: (clave: string, valores?: Record<string, string>) => string, diferencia: number, locale: Locale = "es",
): string {
  const clase = claseSigno(diferencia);
  if (clase === "fl") return t("common_ranking_igual_sp");
  const valor = signo(Math.abs(diferencia), 1, locale).replace(/^\+/, "");
  return t(clase === "up" ? "common_ranking_sobre_sp" : "common_ranking_bajo_sp", { value: valor });
}

/** Euros con 2 decimales, coma decimal y espacio duro antes de «€». Sin signo «+»: los
 * créditos son siempre un saldo, no una variación (a diferencia de los porcentajes). */
export function euros(valor: number, decimales = 2, locale: Locale = "es"): string {
  const r = redondeoMedioArriba(valor, decimales);
  const texto = Math.abs(r).toFixed(decimales).replace(".", locale === "en" ? "." : ",");
  return (r < 0 ? MENOS : "") + texto + ESPACIO_DURO + "€";
}

/** El libro (`liga.creditos_movimientos`) ya cuenta en créditos (1 crédito = 0,01 $): sin conversión. */
export function creditos(saldo: number, locale: Locale = "es"): string {
  return `${miles(Math.round(saldo), locale)} ${locale === "en" ? (Math.round(saldo) === 1 ? "credit" : "credits") : (Math.round(saldo) === 1 ? "crédito" : "créditos")}`;
}

/** Miles con punto separador, sin decimales (recuento de empresas, posiciones en la tabla...). */
export function miles(valor: number, locale: Locale = "es"): string {
  const negativo = valor < 0;
  const texto = Math.trunc(Math.abs(valor))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, locale === "en" ? "," : ".");
  return negativo ? MENOS + texto : texto;
}



/** Nombre de mes en español a partir de un índice 0-11 (admite fuera de rango, como los meses). */
export function nombreMes(indice: number, locale: Locale = "es"): string {
  return new Intl.DateTimeFormat(localeTag(locale), { month: "long", timeZone: "UTC" })
    .format(new Date(Date.UTC(2020, ((indice % 12) + 12) % 12, 1)));
}

function partesMadrid(valor: Date, zona: string): { dia: number; mes: number; anio: number } {
  // Intl con zona fija: el servidor puede correr en UTC (Railway/Vercel) y el día de cierre
  // de bolsa es el de Madrid, no el del reloj del proceso.
  const formateador = new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const partes = formateador.formatToParts(valor);
  const obtener = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value);
  return { dia: obtener("day"), mes: obtener("month") - 1, anio: obtener("year") };
}

/**
 * Fecha en español, hora de Madrid: «1 de febrero» y solo con año si no es el actual
 * (DESIGN.md §10). `ahora` es inyectable para pruebas deterministas.
 */
export function fecha(valor: Date | string, ahora: Date = new Date(), locale: Locale = "es", zona = "Europe/Madrid"): string {
  const d = typeof valor === "string" ? new Date(valor) : valor;
  const { dia, mes, anio } = partesMadrid(d, zona);
  const anioActual = partesMadrid(ahora, zona).anio;
  if (locale === "en") return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: zona, day: "numeric", month: "long", ...(anio !== anioActual ? { year: "numeric" } as const : {}),
  }).format(d);
  const base = `${dia} de ${nombreMes(mes, locale)}`;
  return anio === anioActual ? base : `${base} de ${anio}`;
}

export * from "./porQue";
export * from "./jornada";
