// Herramientas públicas para que un asistente ayude a montar una estrategia: conocen el catálogo
// de reglas y comprueban un borrador. No guardan nada: crearla sigue siendo cosa del usuario en la web.
import { z } from "zod";
import { consultarPublico } from "../backend";
import { idiomaSchema } from "../comun";
import { conAviso, urlPublica } from "../descargo";
import type { DefinicionHerramienta, Resultado } from "../herramienta";

const CLAVES_PESO = ["negocio", "precio", "deuda", "pronto", "pregunta"] as const;

function sinBackend(lang: "es" | "en"): Resultado {
  const error = lang === "en" ? "The strategy catalog is temporarily unavailable." : "El catálogo de estrategias no está disponible ahora mismo.";
  return { datos: conAviso({ error }, lang, urlPublica("/crear", lang)), error: true };
}

const esquemaCatalogo = z.strictObject({ lang: idiomaSchema });

type CatalogoApi = { version: number } & Record<string, unknown>;

export const catalogoDeEstrategias: DefinicionHerramienta<typeof esquemaCatalogo> = {
  nombre: "get_strategy_catalog",
  titulo: "Strategy building blocks",
  descripcion:
    "Vennett's catalog to build a strategy: the rules a user can combine (with parameters and limits), the weights, the number of companies, allocation, sector cap and example presets. Use it to turn a user's idea into a draft recipe, then validate it with check_strategy_draft. Rule keys and parameter names are used exactly as returned.",
  esquema: esquemaCatalogo,
  async ejecutar({ lang }) {
    const r = await consultarPublico<CatalogoApi>("/catalogo", { lang, revalidar: 3600 });
    if (!r.ok) return sinBackend(lang);
    const { version, ...catalogo } = r.datos;
    return {
      datos: conAviso(
        {
          catalog_version: version,
          catalog: catalogo,
          recipe_format: {
            idea: "optional text, max 400 characters",
            rules: "list of { clave, params } using rule keys and parameter names from catalog.reglas",
            excluded_tickers: "list of tickers to always leave out",
            weights: `object with the keys ${CLAVES_PESO.join(", ")}; values follow catalog.pesos (step and maximum)`,
            company_count: "one of catalog.n_empresas",
            allocation: "one of catalog.repartos",
            max_per_sector: "integer from 0 to catalog.max_por_sector",
          },
        },
        lang,
        urlPublica("/crear", lang),
      ),
    };
  },
};

const valorRegla = z.union([z.number(), z.string(), z.array(z.union([z.number(), z.string()]).describe("List item: a number or a string.")).max(40)]).describe("Parameter value: a number, a string, or a list of up to 40 numbers or strings.");

export const camposBorrador = {
  idea: z.string().max(400).optional().describe("The user's idea in their own words. String, max 400 characters. Optional."),
  rules: z.array(z.strictObject({
    clave: z.string().max(40).describe("Rule key from catalog.reglas in get_strategy_catalog, max 40 characters. Required."),
    params: z.record(z.string().max(40), valorRegla).default({}).describe("Parameter values for the rule, by parameter name from get_strategy_catalog. Names max 40 characters. Default: {}."),
  }).describe("One rule of the draft: a rule key and its parameter values.")).max(30).describe("Rules to combine, max 30 items. Each item uses a rule key and its parameters from get_strategy_catalog. Required."),
  excluded_tickers: z.array(z.string().max(16).describe("Ticker symbol to leave out, max 16 characters.")).max(50).default([]).describe("Tickers to always leave out, max 50 items. Each ticker is a string, max 16 characters. Default: []."),
  question: z.string().max(160).optional().describe("Optional yes or no question for the strategy. String, max 160 characters."),
  weights: z.record(z.enum(CLAVES_PESO), z.number().int().min(0).max(100).describe("Integer percentage weight from 0 to 100.")).describe('Weight of each dimension, with exactly the keys "negocio", "precio", "deuda", "pronto" and "pregunta". Each value is an integer percentage from 0 to 100. Required.'),
  company_count: z.number().int().describe("Number of companies in the portfolio. Integer, one of the values in catalog.n_empresas from get_strategy_catalog. Required."),
  allocation: z.string().max(20).describe("Allocation of the portfolio by capital. String, max 20 characters, one of the values in catalog.repartos from get_strategy_catalog. Required."),
  max_per_sector: z.number().int().describe("Maximum companies per sector. Integer from 0 to the limit in catalog.max_por_sector from get_strategy_catalog. Required."),
  lang: idiomaSchema,
};

const esquemaBorrador = z.strictObject(camposBorrador);

type ValidacionApi = { valida: boolean; errores: string[]; catalogo_version: number };

export const comprobarBorrador: DefinicionHerramienta<typeof esquemaBorrador> = {
  nombre: "check_strategy_draft",
  titulo: "Check a strategy draft",
  descripcion:
    "Checks a draft strategy recipe against Vennett's engine WITHOUT saving anything. Returns whether it is valid and, if not, what to fix in plain language. When valid, it returns the link where the user creates it in the web app. Nothing is created or changed in any account.",
  esquema: esquemaBorrador,
  async ejecutar({ idea, rules, excluded_tickers, question, weights, company_count, allocation, max_per_sector, lang }) {
    const r = await consultarPublico<ValidacionApi>("/catalogo/validar", {
      lang,
      cuerpo: { idea, reglas: rules, excluidas: excluded_tickers, pregunta: question, pesos: weights, n_empresas: company_count, reparto: allocation, max_por_sector: max_per_sector },
    });
    if (!r.ok) return sinBackend(lang);
    const crear = urlPublica("/crear", lang);
    const url = r.datos.valida && idea ? `${crear}?idea=${encodeURIComponent(idea)}` : crear;
    return {
      datos: conAviso(
        {
          valid: r.datos.valida,
          errors: r.datos.errores,
          catalog_version: r.datos.catalogo_version,
          ...(r.datos.valida
            ? { next_step: lang === "en" ? "The draft is valid. The user creates and saves it in the web app; this assistant cannot create strategies." : "El borrador es válido. La estrategia la crea y la guarda el usuario en la web; este asistente no puede crearla.", create_url: url }
            : {}),
        },
        lang,
        crear,
      ),
      error: false,
    };
  },
};
