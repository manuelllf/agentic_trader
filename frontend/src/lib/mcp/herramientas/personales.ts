// Herramientas del MCP personal (nivel 2): solo lectura y solo datos del titular del token.
// La propiedad la decide el backend (`/liga/mcp`, RLS); aquí solo se da forma a la respuesta.
import { z } from "zod";
import type { Locale } from "@/i18n/locale";
import { escribirPropio, leerPropio, type LecturaBackend } from "../backend";
import { idiomaSchema, redondear } from "../comun";
import { conAviso, urlPublica } from "../descargo";
import { ESCRITURA_BORRADOR, type DefinicionHerramienta, type HerramientaAny, type Resultado } from "../herramienta";
import { camposBorrador, catalogoDeEstrategias, comprobarBorrador } from "./estrategias";
import { HERRAMIENTAS_PUBLICAS } from "./publicas";

export type ContextoPersonal = { token: string };

// El backend manda las rentabilidades ya en porcentaje y los decimales como texto.
type Decimal = number | string;
const pct = (v: Decimal | null | undefined): number | null => (v == null ? null : redondear(Number(v)));

function sinDatos(lectura: Extract<LecturaBackend<unknown>, { ok: false }>, lang: Locale, url: string): Resultado {
  const mensajes: Record<number, string> = {
    404: lang === "en" ? "Not found among your strategies." : "No está entre tus estrategias.",
    401: lang === "en" ? "Your session is no longer valid. Reconnect the assistant." : "La sesión ya no es válida. Vuelve a conectar el asistente.",
    403: lectura.detalle ?? (lang === "en" ? "This connection is not allowed to do that." : "Esta conexión no puede hacer eso."),
    422: lectura.detalle ?? (lang === "en" ? "The draft is not valid. Check it with check_strategy_draft." : "El borrador no es válido. Compruébalo con check_strategy_draft."),
    429: lang === "en" ? "Too many drafts for now. Try again later." : "Demasiados borradores por ahora. Prueba más tarde.",
  };
  const error = mensajes[lectura.estado] ?? (lang === "en" ? "Vennett is temporarily unavailable." : "Vennett no está disponible ahora mismo.");
  return { datos: conAviso({ error }, lang, url), error: true };
}

type JornadaApi = { numero: number; dia_base: string; dia_fin: string; rentabilidad: Decimal; sp500: Decimal; diferencia: Decimal };
const jornada = (j: JornadaApi) => ({
  round: j.numero,
  from: j.dia_base,
  to: j.dia_fin,
  return_pct: pct(j.rentabilidad),
  sp500_return_pct: pct(j.sp500),
  difference_vs_sp500_pp: pct(j.diferencia),
});

const esquemaListado = z.strictObject({ include_drafts: z.boolean().default(true), lang: idiomaSchema });

type EstrategiaApi = { id: string; nombre: string; estado: string; visibilidad: string; renueva_cada_dia_1: boolean; ultima_jornada: JornadaApi | null };

const misEstrategias: DefinicionHerramienta<typeof esquemaListado, ContextoPersonal> = {
  nombre: "get_my_strategies",
  titulo: "My strategies",
  descripcion:
    "Lists the strategies of the signed-in Vennett user: name, state (draft, enrolled, playing, retired), visibility, whether it renews on day 1, and the last closed round. Simulated, educational data.",
  esquema: esquemaListado,
  async ejecutar({ include_drafts, lang }, { token }) {
    const url = urlPublica("/mias", lang);
    const r = await leerPropio<EstrategiaApi[]>("/estrategias", token, { incluir_borradores: include_drafts });
    if (!r.ok) return sinDatos(r, lang, url);
    return {
      datos: conAviso(
        {
          strategies: r.datos.map((e) => ({
            id: e.id,
            name: e.nombre,
            state: e.estado,
            visibility: e.visibilidad,
            renews_on_day_1: e.renueva_cada_dia_1,
            last_round: e.ultima_jornada ? jornada(e.ultima_jornada) : null,
          })),
        },
        lang,
        url,
      ),
    };
  },
};

const esquemaDetalle = z.strictObject({ strategy_id: z.uuid(), lang: idiomaSchema });

type DetalleApi = {
  id: string; nombre: string; estado: string; visibilidad: string; renueva_cada_dia_1: boolean;
  receta: { idea: string | null; reglas: Record<string, unknown>[]; excluidas: string[]; pregunta: string | null; n_empresas: number; reparto: string; max_por_sector: number; nombres?: Record<string, string> | null } | null;
  posiciones: { ticker: string; nombre: string; peso: Decimal; fecha_entrada: string | null }[];
  jornada_en_curso: { numero: number; desde: string; hasta: string; rentabilidad: Decimal | null; sp500: Decimal | null; diferencia: Decimal | null } | null;
  metricas: { jornadas: number; acumulado: { rentabilidad: Decimal; sp500: Decimal; diferencia_pp: Decimal; desde: string; hasta: string } | null };
};

const detalleEstrategia: DefinicionHerramienta<typeof esquemaDetalle, ContextoPersonal> = {
  nombre: "get_my_strategy_detail",
  titulo: "My strategy in detail",
  descripcion:
    "Detail of ONE strategy owned by the signed-in user: rules, current positions with weights, round in progress versus the S&P 500 and cumulative metrics. Returns not found for strategies of other users.",
  esquema: esquemaDetalle,
  async ejecutar({ strategy_id, lang }, { token }) {
    const url = urlPublica("/mias", lang);
    const r = await leerPropio<DetalleApi>(`/estrategias/${strategy_id}`, token);
    if (!r.ok) return sinDatos(r, lang, url);
    const d = r.datos;
    const acumulado = d.metricas.acumulado;
    return {
      datos: conAviso(
        {
          id: d.id,
          name: d.nombre,
          state: d.estado,
          visibility: d.visibilidad,
          renews_on_day_1: d.renueva_cada_dia_1,
          recipe: d.receta && {
            idea: d.receta.idea,
            rules: d.receta.reglas,
            excluded_tickers: d.receta.excluidas,
            yes_no_question: d.receta.pregunta,
            companies: d.receta.n_empresas,
            weighting: d.receta.reparto,
            max_per_sector: d.receta.max_por_sector,
            company_names: d.receta.nombres ?? null,
          },
          positions: d.posiciones.map((p) => ({ ticker: p.ticker, name: p.nombre, weight_pct: pct(p.peso), entry_date: p.fecha_entrada })),
          round_in_progress: d.jornada_en_curso && {
            round: d.jornada_en_curso.numero,
            from: d.jornada_en_curso.desde,
            to: d.jornada_en_curso.hasta,
            return_pct: pct(d.jornada_en_curso.rentabilidad),
            sp500_return_pct: pct(d.jornada_en_curso.sp500),
            difference_vs_sp500_pp: pct(d.jornada_en_curso.diferencia),
          },
          cumulative: {
            rounds: d.metricas.jornadas,
            return_pct: pct(acumulado?.rentabilidad),
            sp500_return_pct: pct(acumulado?.sp500),
            difference_vs_sp500_pp: pct(acumulado?.diferencia_pp),
            from: acumulado?.desde ?? null,
            to: acumulado?.hasta ?? null,
          },
        },
        lang,
        url,
      ),
    };
  },
};

const esquemaResultados = z.strictObject({
  strategy_id: z.uuid().optional().describe("Optional. Omit to include all your strategies."),
  limit: z.number().int().min(1).max(52).default(12),
  lang: idiomaSchema,
});

type ResultadoApi = JornadaApi & { estrategia_id: string; estrategia_nombre: string; jornada: number };

const resultadosPropios: DefinicionHerramienta<typeof esquemaResultados, ContextoPersonal> = {
  nombre: "get_my_jornada_results",
  titulo: "My round results",
  descripcion: "Round-by-round results (strategy return, S&P 500 return and difference) of one or all strategies of the signed-in user, newest first.",
  esquema: esquemaResultados,
  async ejecutar({ strategy_id, limit, lang }, { token }) {
    const url = urlPublica("/mias", lang);
    const r = await leerPropio<(ResultadoApi & { numero?: number })[]>("/resultados", token, { estrategia_id: strategy_id, limite: limit });
    if (!r.ok) return sinDatos(r, lang, url);
    return {
      datos: conAviso(
        {
          results: r.datos.map((x) => ({
            strategy_id: x.estrategia_id,
            strategy: x.estrategia_nombre,
            ...jornada({ ...x, numero: x.jornada }),
          })),
        },
        lang,
        url,
      ),
    };
  },
};

const esquemaAtribucion = z.strictObject({
  strategy_id: z.uuid().describe("UUID of one of the signed-in user's own strategies."),
  round: z.number().int().min(1).max(52).optional().describe("Optional. Closed round number to explain. Omit for the latest closed round."),
  lang: idiomaSchema,
});

type AtribucionApi = {
  estrategia_id: string; estrategia_nombre: string;
  jornada: JornadaApi;
  empresas: { ticker: string; nombre: string; sector: string | null; peso: Decimal; rentabilidad: Decimal; aporte: Decimal }[];
  sectores: { sector: string; peso: Decimal; aporte: Decimal }[];
};

// Solo una jornada cerrada y solo estrategias del titular: es lo que la ficha ya enseña a su dueño.
const atribucionJornada: DefinicionHerramienta<typeof esquemaAtribucion, ContextoPersonal> = {
  nombre: "get_my_round_attribution",
  titulo: "My round attribution",
  descripcion:
    "Explains one CLOSED round of ONE strategy owned by the signed-in user: which companies and sectors added or subtracted points (weight, company return and contribution in percentage points, dividends included), versus the S&P 500 round result. Omit round for the latest closed round. Returns not found for strategies of other users.",
  esquema: esquemaAtribucion,
  async ejecutar({ strategy_id, round, lang }, { token }) {
    const url = urlPublica("/mias", lang);
    const r = await leerPropio<AtribucionApi>(`/estrategias/${strategy_id}/atribucion`, token, { jornada: round });
    if (!r.ok) return sinDatos(r, lang, url);
    const d = r.datos;
    return {
      datos: conAviso(
        {
          strategy_id: d.estrategia_id,
          strategy: d.estrategia_nombre,
          round: jornada(d.jornada),
          companies: d.empresas.map((e) => ({
            ticker: e.ticker,
            name: e.nombre,
            sector: e.sector,
            weight_pct: pct(e.peso),
            return_pct: pct(e.rentabilidad),
            contribution_pp: pct(e.aporte),
          })),
          sectors: d.sectores.map((s) => ({
            sector: s.sector,
            weight_pct: pct(s.peso),
            contribution_pp: pct(s.aporte),
          })),
          note: lang === "en"
            ? "Contributions sum to the round return; cash yields 0%. Returns include dividends."
            : "Las contribuciones suman la rentabilidad de la jornada; la caja rinde 0 %. Las rentabilidades incluyen dividendos.",
        },
        lang,
        url,
        d.jornada.dia_fin,
      ),
    };
  },
};

const esquemaPosicion = z.strictObject({ lang: idiomaSchema });

type PosicionApi = {
  temporada_nombre: string | null; total_equipos: number; jornada_provisional: number | null; sp_temporada: Decimal | null;
  estrategias: { estrategia_id: string; nombre: string; posicion: number; jornadas: number; rentabilidad_acumulada: Decimal | null; dif_sp: Decimal; provisional: boolean }[];
};

const posicionEnLiga: DefinicionHerramienta<typeof esquemaPosicion, ContextoPersonal> = {
  nombre: "get_my_league_position",
  titulo: "My league position",
  descripcion: "Standing of the signed-in user's own strategies in the active league season: position, rounds played, cumulative return and difference versus the S&P 500.",
  esquema: esquemaPosicion,
  async ejecutar({ lang }, { token }) {
    const url = urlPublica("/liga", lang);
    const r = await leerPropio<PosicionApi>("/posicion", token);
    if (!r.ok) return sinDatos(r, lang, url);
    return {
      datos: conAviso(
        {
          season: r.datos.temporada_nombre,
          total_strategies: r.datos.total_equipos,
          provisional_round: r.datos.jornada_provisional,
          sp500_season_return_pct: pct(r.datos.sp_temporada),
          strategies: r.datos.estrategias.map((e) => ({
            strategy_id: e.estrategia_id,
            name: e.nombre,
            position: e.posicion,
            rounds_played: e.jornadas,
            return_pct: pct(e.rentabilidad_acumulada),
            difference_vs_sp500_pp: pct(e.dif_sp),
            provisional: e.provisional,
          })),
        },
        lang,
        url,
      ),
    };
  },
};

const esquemaCrear = z.strictObject({ name: z.string().min(1).max(28).describe("Strategy name, up to 28 characters."), ...camposBorrador });

const crearBorrador: DefinicionHerramienta<typeof esquemaCrear, ContextoPersonal> = {
  nombre: "create_strategy_draft",
  titulo: "Create a private strategy draft",
  descripcion:
    "Creates ONE private draft strategy in the signed-in user's Vennett account from a recipe (build it with get_strategy_catalog and validate it with check_strategy_draft first). It only works if the user allowed this assistant to create drafts when connecting or later in Your account. It cannot enrol the strategy in a round, publish it, or change or delete anything that already exists: the user reviews and saves it in the app.",
  esquema: esquemaCrear,
  anotaciones: ESCRITURA_BORRADOR,
  async ejecutar({ name, idea, rules, excluded_tickers, question, weights, company_count, allocation, max_per_sector, lang }, { token }) {
    const url = urlPublica("/mias", lang);
    const r = await escribirPropio<{ id: string; nombre: string; estado: string; receta_id: number }>("/borradores", token, {
      nombre: name, idea, reglas: rules, excluidas: excluded_tickers, pregunta: question, pesos: weights,
      n_empresas: company_count, reparto: allocation, max_por_sector: max_per_sector,
    });
    if (!r.ok) return sinDatos(r, lang, url);
    return {
      datos: conAviso(
        {
          created: true,
          id: r.datos.id,
          name: r.datos.nombre,
          state: r.datos.estado,
          next_step: lang === "en" ? "A private draft was created. The user opens Vennett, reviews it and decides whether to enrol it." : "Se creó un borrador privado. El usuario lo abre en Vennett, lo revisa y decide si lo apunta.",
        },
        lang,
        url,
      ),
    };
  },
};

const catalogoPersonal: HerramientaAny<ContextoPersonal> = {
  ...catalogoDeEstrategias,
  ejecutar: (args: Parameters<typeof catalogoDeEstrategias.ejecutar>[0]) => catalogoDeEstrategias.ejecutar(args),
};

// Misma comprobación que la pública; aquí el siguiente paso puede ser crear el borrador.
const comprobarPersonal: HerramientaAny<ContextoPersonal> = {
  ...comprobarBorrador,
  descripcion:
    "Checks a draft strategy recipe against Vennett's engine WITHOUT saving anything. Returns whether it is valid and, if not, what to fix in plain language. Run it before create_strategy_draft.",
  async ejecutar(args: Parameters<typeof comprobarBorrador.ejecutar>[0]) {
    const r = await comprobarBorrador.ejecutar(args);
    if (r.datos.valid) {
      r.datos.next_step = args.lang === "en"
        ? "The draft is valid. Create it with create_strategy_draft if the user allowed drafts; otherwise the user creates it in the web app."
        : "El borrador es válido. Créalo con create_strategy_draft si el usuario permitió borradores; si no, lo crea en la web.";
    }
    return r;
  },
};

// Una herramienta pública servida aquí: el token no le llega.
const sinToken = (h: HerramientaAny): HerramientaAny<ContextoPersonal> => ({ ...h, ejecutar: (args) => h.ejecutar(args) });

export const HERRAMIENTAS_PERSONALES: HerramientaAny<ContextoPersonal>[] = [
  misEstrategias,
  detalleEstrategia,
  resultadosPropios,
  atribucionJornada,
  posicionEnLiga,
  catalogoPersonal,
  comprobarPersonal,
  crearBorrador,
  // El resto del público, para que con cuenta baste un conector.
  ...HERRAMIENTAS_PUBLICAS.filter((h) => h !== catalogoDeEstrategias && h !== comprobarBorrador).map(sinToken),
];
