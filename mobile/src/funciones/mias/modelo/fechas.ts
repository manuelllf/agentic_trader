/**
 * Calcula la fecha/hora UTC correspondiente a las 16:00 de Nueva York (cierre de bolsa)
 * para un día `YYYY-MM-DD`, respetando el horario de verano de EE. UU.
 */
export function cierreMercadoNY(diaIso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(diaIso.trim());
  if (!m) return null;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);

  // Aproximación inicial: 21:00 UTC (16:00 EST); ajustamos con la hora real en America/New_York.
  const base = new Date(Date.UTC(anio, mes - 1, dia, 21, 0, 0));
  try {
    const partes = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(base);
    const horaNY = Number(partes.find((p) => p.type === "hour")?.value ?? 16);
    const diffHoras = 16 - horaNY;
    return new Date(base.getTime() + diffHoras * 3_600_000);
  } catch {
    return base;
  }
}

/** Formatea día de la semana y hora (24h) en la zona horaria del dispositivo. */
export function formatearDiaHora(
  fecha: Date | string,
  idioma: "es" | "en",
): { diaSemana: string; hora: string } | null {
  const d = typeof fecha === "string" ? new Date(fecha) : fecha;
  if (Number.isNaN(d.getTime())) return null;
  const tag = idioma === "en" ? "en-US" : "es-ES";
  const diaSemana = d.toLocaleDateString(tag, { weekday: "long" });
  const hora = d.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return { diaSemana, hora };
}

/** Formatea una fecha `YYYY-MM-DD` como «lunes 14» o «Monday 14». */
export function formatearDiaMesNumero(diaIso: string, idioma: "es" | "en"): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(diaIso.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  const tag = idioma === "en" ? "en-US" : "es-ES";
  const diaSemana = d.toLocaleDateString(tag, { weekday: "long" });
  return `${diaSemana} ${d.getDate()}`;
}
