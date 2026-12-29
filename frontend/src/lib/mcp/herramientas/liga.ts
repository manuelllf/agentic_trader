import { z } from "zod";
import type { Locale } from "@/i18n/locale";
import { PLAZO_MS } from "../backend";
import { idiomaSchema, redondear } from "../comun";
import { conAviso, urlPublica } from "../descargo";
import type { DefinicionHerramienta, Resultado } from "../herramienta";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type Casa = "alpha" | "omega" | "lambda";
type Decimal = number | string;
type Fila = {
  posicion: number;
  equipo: { nombre: string; casa: Casa | null };
  jornadas: number;
  // La API manda las rentabilidades ya en porcentaje y los decimales como texto.
  acumulado: { rentabilidad: Decimal; sp500: Decimal; diferencia_pp: Decimal; hasta: string; incompleta: boolean } | null;
};
type Clasificacion = {
  temporada: { nombre: string; cuenta: boolean; estado: string; n_jornadas: number };
  total: number;
  filas: Fila[];
  sp_temporada?: Decimal | null;
};

async function leerClasificacion(cuantos: number): Promise<Clasificacion | null> {
  try {
    const r = await fetch(`${API_URL}/liga/publico/clasificacion?cuantos=${cuantos}`, { next: { revalidate: 600 }, signal: AbortSignal.timeout(PLAZO_MS) });
    return r.ok ? ((await r.json()) as Clasificacion) : null;
  } catch {
    return null;
  }
}

/** Solo lo que ya enseña la clasificación pública y nada de personas: ni alias de autor ni identificadores. */
function filaPublica(f: Fila) {
  const a = f.acumulado;
  return {
    position: f.posicion,
    strategy: f.equipo.nombre,
    house: f.equipo.casa,
    rounds_played: f.jornadas,
    return_pct: a ? redondear(Number(a.rentabilidad)) : null,
    sp500_return_pct: a ? redondear(Number(a.sp500)) : null,
    difference_vs_sp500_pp: a ? redondear(Number(a.diferencia_pp)) : null,
    incomplete_history: a?.incompleta ?? null,
  };
}

function ultimaFecha(filas: Fila[]): string | null {
  const fechas = filas.map((f) => f.acumulado?.hasta).filter((x): x is string => !!x).sort();
  return fechas.at(-1) ?? null;
}

function sinLiga(lang: Locale): Resultado {
  const message = lang === "en" ? "The public league data is not available right now." : "Los datos públicos de la liga no están disponibles ahora mismo.";
  return { datos: conAviso({ available: false, message }, lang, urlPublica("/liga", lang)), error: true };
}

const esquemaClasificacion = z.strictObject({
  limit: z.number().int().min(1).max(50).default(20).describe("Maximum number of strategies to return. Integer from 1 to 50. Default: 20."),
  lang: idiomaSchema,
});

export const clasificacionLiga: DefinicionHerramienta<typeof esquemaClasificacion> = {
  nombre: "get_league_standings",
  titulo: "League standings",
  descripcion:
    "Public Vennett league standings for the current season, ranked by cumulative return: strategy name, rounds and return versus the S&P 500. Paper trading (simulated money). No user aliases are returned.",
  esquema: esquemaClasificacion,
  async ejecutar({ limit, lang }) {
    const datos = await leerClasificacion(limit);
    if (!datos) return sinLiga(lang);
    return {
      datos: conAviso(
        {
          season: { name: datos.temporada.nombre, status: datos.temporada.estado, rounds: datos.temporada.n_jornadas, counts: datos.temporada.cuenta },
          total_strategies: datos.total,
          sp500_season_return_pct: datos.sp_temporada != null ? redondear(Number(datos.sp_temporada)) : null,
          standings: datos.filas.slice(0, limit).map(filaPublica),
        },
        lang,
        urlPublica("/liga", lang),
        ultimaFecha(datos.filas),
      ),
    };
  },
};

const DESCRIPCION_CASA: Record<Casa, Record<Locale, string>> = {
  alpha: {
    es: "Alpha es un agente de IA que gestiona una cartera simulada con reglas duras, una ficha escrita antes de cada compra y un revisor.",
    en: "Alpha is an AI agent that runs a simulated portfolio with hard limits, a written file before each purchase and a reviewer.",
  },
  omega: {
    es: "Omega es una estrategia de momentum con reglas fijas y un filtro manual.",
    en: "Omega is a momentum strategy with fixed rules and a manual filter.",
  },
  lambda: {
    es: "Lambda es una estrategia de la casa que elige entre empresas líquidas.",
    en: "Lambda is a house strategy that picks among liquid companies.",
  },
};

const esquemaCasa = z.strictObject({
  strategy: z.enum(["all", "alpha", "omega", "lambda"]).default("all").describe('House strategy to return: "all" for Alpha, Omega and Lambda, or one of "alpha", "omega", "lambda". Default: "all".'),
  lang: idiomaSchema,
});

type HistorialCasa = {
  temporada: { nombre: string };
  jornadas: {
    numero: number; dia_base: string; dia_fin: string; sp500: Decimal;
    estrategias: { clave: string; nombre: string; rentabilidad: Decimal; diferencia: Decimal }[];
  }[];
};

async function leerHistorialCasa(limite: number): Promise<HistorialCasa | null> {
  try {
    const r = await fetch(`${API_URL}/liga/publico/historial-casa?limite=${limite}`, { next: { revalidate: 600 }, signal: AbortSignal.timeout(PLAZO_MS) });
    return r.ok ? ((await r.json()) as HistorialCasa) : null;
  } catch {
    return null;
  }
}

const esquemaHistorial = z.strictObject({
  limit: z.number().int().min(1).max(52).default(12).describe("Maximum number of closed rounds to return, the most recent ones. Integer from 1 to 52. Default: 12."),
  lang: idiomaSchema,
});

export const historialDeLaCasa: DefinicionHerramienta<typeof esquemaHistorial> = {
  nombre: "get_house_round_history",
  titulo: "House strategies round by round",
  descripcion:
    "Round-by-round history of Vennett's three house strategies (Alpha, Omega, Lambda) in closed rounds: return of each house strategy and of the S&P 500, and the difference. Public results only: never holdings, and no user strategies or aliases. Paper trading (simulated money).",
  esquema: esquemaHistorial,
  async ejecutar({ limit, lang }) {
    const datos = await leerHistorialCasa(limit);
    if (!datos) return sinLiga(lang);
    const rounds = datos.jornadas;
    return {
      datos: conAviso(
        {
          season: datos.temporada.nombre,
          rounds: rounds.map((j) => ({
            round: j.numero,
            from: j.dia_base,
            to: j.dia_fin,
            sp500_return_pct: redondear(Number(j.sp500)),
            house_strategies: j.estrategias.map((e) => ({
              strategy: e.clave,
              name: e.nombre,
              return_pct: redondear(Number(e.rentabilidad)),
              difference_vs_sp500_pp: redondear(Number(e.diferencia)),
            })),
          })),
        },
        lang,
        urlPublica("/liga", lang),
        rounds.at(-1)?.dia_fin ?? null,
      ),
    };
  },
};

export const estrategiasDeLaCasa: DefinicionHerramienta<typeof esquemaCasa> = {
  nombre: "get_house_strategies",
  titulo: "House strategies (Alpha, Omega, Lambda)",
  descripcion:
    "Cumulative results of Vennett's three house strategies (Alpha, Omega, Lambda) against the S&P 500, with a short description of each. Never returns individual holdings.",
  esquema: esquemaCasa,
  async ejecutar({ strategy, lang }) {
    const datos = await leerClasificacion(100);
    if (!datos) return sinLiga(lang);
    const casa = datos.filas.filter((f) => f.equipo.casa && (strategy === "all" || f.equipo.casa === strategy));
    return {
      datos: conAviso(
        {
          season: datos.temporada.nombre,
          strategies: casa.map((f) => ({
            ...filaPublica(f),
            description: DESCRIPCION_CASA[f.equipo.casa as Casa][lang],
            page: urlPublica(`/estrategias/${f.equipo.casa}`, lang),
          })),
          note: lang === "en" ? "Holdings are not published." : "Las posiciones no se publican.",
        },
        lang,
        urlPublica("/estrategias", lang),
        ultimaFecha(casa),
      ),
    };
  },
};
