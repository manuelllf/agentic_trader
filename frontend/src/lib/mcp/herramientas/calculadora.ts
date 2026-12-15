import { z } from "zod";
import { CALCULADORAS_MCP, NOMBRES_CALCULADORAS } from "../calculadoras";
import { idiomaSchema } from "../comun";
import { conAviso, urlPublica } from "../descargo";
import type { DefinicionHerramienta } from "../herramienta";

const numero = (min: number, max: number) => z.number().min(min).max(max).optional();

const esquema = z.strictObject({
  calculator: z.enum(NOMBRES_CALCULADORAS),
  initial_capital: numero(0, 1_000_000_000),
  monthly_contribution: numero(0, 10_000_000),
  annual_rate_pct: numero(-50, 100).describe("Percentage, e.g. 7 for 7 %."),
  years: numero(0.1, 100),
  inflation_pct: z.number().min(0).max(30).default(2.5),
  target_amount: numero(1, 1_000_000_000),
  monthly_expenses: numero(1, 1_000_000),
  withdrawal_rate_pct: z.number().min(0.5).max(15).default(4),
  fee_a_pct: numero(0, 10),
  fee_b_pct: numero(0, 10),
  final_amount: numero(0.01, 1_000_000_000),
  lang: idiomaSchema,
});

export const calculadoraFinanciera: DefinicionHerramienta<typeof esquema> = {
  nombre: "run_financial_calculator",
  titulo: "Financial calculators",
  descripcion:
    "Deterministic calculators: compound_interest (needs years), monthly_savings_goal (needs target_amount and years), fire (needs monthly_expenses), fund_fees (needs years, fee_a_pct and fee_b_pct), annualized_return (needs initial_capital, final_amount and years). Rates are percentages.",
  esquema,
  async ejecutar({ calculator, lang, ...entrada }) {
    const r = CALCULADORAS_MCP[calculator](entrada);
    const url = urlPublica(r.ruta, lang);
    if (!r.ok) return { datos: conAviso({ error: `missing or invalid arguments: ${r.faltan.join(", ")}` }, lang, url), error: true };
    return { datos: conAviso({ calculator, ...r.datos }, lang, url) };
  },
};
