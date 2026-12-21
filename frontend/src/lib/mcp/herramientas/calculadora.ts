import { z } from "zod";
import { CALCULADORAS_MCP, NOMBRES_CALCULADORAS } from "../calculadoras";
import { idiomaSchema } from "../comun";
import { conAviso, urlPublica } from "../descargo";
import type { DefinicionHerramienta } from "../herramienta";

const numero = (min: number, max: number, descripcion: string) => z.number().min(min).max(max).optional().describe(descripcion);

const esquema = z.strictObject({
  calculator: z.enum(NOMBRES_CALCULADORAS).describe('Calculator to run: one of "compound_interest", "monthly_savings_goal", "fire", "fund_fees" or "annualized_return". Required. See the tool description for what each calculator needs.'),
  initial_capital: numero(0, 1_000_000_000, "Initial capital in euros, from 0 to 1000000000. Optional."),
  monthly_contribution: numero(0, 10_000_000, "Monthly contribution in euros, from 0 to 10000000. Optional."),
  annual_rate_pct: numero(-50, 100, "Annual rate as a percentage, for example 7 for 7 %. From -50 to 100. Optional."),
  years: numero(0.1, 100, "Time period in years, from 0.1 to 100. Optional unless the chosen calculator requires it."),
  inflation_pct: z.number().min(0).max(30).default(2.5).describe("Annual inflation as a percentage, from 0 to 30. Default: 2.5."),
  target_amount: numero(1, 1_000_000_000, "Target amount in euros, from 1 to 1000000000. Required by monthly_savings_goal."),
  monthly_expenses: numero(1, 1_000_000, "Monthly expenses in euros, from 1 to 1000000. Required by fire."),
  withdrawal_rate_pct: z.number().min(0.5).max(15).default(4).describe("Withdrawal rate as a percentage, from 0.5 to 15. Default: 4."),
  fee_a_pct: numero(0, 10, "Annual fee of fund A as a percentage, from 0 to 10. Required by fund_fees."),
  fee_b_pct: numero(0, 10, "Annual fee of fund B as a percentage, from 0 to 10. Required by fund_fees."),
  final_amount: numero(0.01, 1_000_000_000, "Final amount in euros, from 0.01 to 1000000000. Required by annualized_return."),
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
