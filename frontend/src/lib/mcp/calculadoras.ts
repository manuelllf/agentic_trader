// Las cinco calculadoras expuestas por MCP. Cada una es una función pura sobre las de `lib/calculos.ts`
// (las mismas que usa la web): añadir otra es añadir una entrada al registro.
import {
  aporteNecesario, comisionesFondos, interesCompuesto, mesesHastaObjetivo, objetivoFire,
  rentabilidadAnualizada, tasaReal, valorPresente,
} from "@/lib/calculos";
import { redondear } from "./comun";

export type EntradaCalculadora = {
  initial_capital?: number;
  monthly_contribution?: number;
  annual_rate_pct?: number;
  years?: number;
  inflation_pct: number;
  target_amount?: number;
  monthly_expenses?: number;
  withdrawal_rate_pct: number;
  fee_a_pct?: number;
  fee_b_pct?: number;
  final_amount?: number;
};

export type SalidaCalculadora =
  | { ok: true; datos: Record<string, unknown>; ruta: string }
  | { ok: false; faltan: string[]; ruta: string };

type Calculadora = (e: EntradaCalculadora) => SalidaCalculadora;

const pct = (n: number | undefined): number => (n ?? 0) / 100;
const faltan = (ruta: string, ...campos: [string, unknown][]): SalidaCalculadora | null => {
  const sin = campos.filter(([, v]) => v === undefined).map(([k]) => k);
  return sin.length ? { ok: false, faltan: sin, ruta } : null;
};

const interes: Calculadora = (e) => {
  const ruta = "/calculadoras/interes-compuesto";
  const falta = faltan(ruta, ["years", e.years]);
  if (falta) return falta;
  const anios = e.years as number;
  const tasa = pct(e.annual_rate_pct);
  const inflacion = pct(e.inflation_pct);
  const r = interesCompuesto({ capital: e.initial_capital, aporte: e.monthly_contribution, tasaAnual: tasa, anios });
  return {
    ok: true,
    ruta,
    datos: {
      final_amount: redondear(r.final),
      total_contributed: redondear(r.aportado),
      interest_earned: redondear(r.intereses),
      final_amount_in_todays_money: redondear(valorPresente(r.final, inflacion, anios)),
      real_annual_rate_pct: redondear(tasaReal(tasa, inflacion) * 100, 3),
      assumptions: { contribution_at_end_of_month: true, annual_rate_is_effective: true, inflation_pct: redondear(inflacion * 100) },
      by_year: r.filas.map((f) => ({ year: f.anio, balance: redondear(f.saldo), contributed: redondear(f.aportado) })),
    },
  };
};

const ahorroObjetivo: Calculadora = (e) => {
  const ruta = "/calculadoras/ahorro-mensual-objetivo";
  const falta = faltan(ruta, ["target_amount", e.target_amount], ["years", e.years]);
  if (falta) return falta;
  const objetivo = e.target_amount as number;
  return {
    ok: true,
    ruta,
    datos: {
      monthly_saving_needed: Math.ceil(aporteNecesario({ capital: e.initial_capital, tasaAnual: pct(e.annual_rate_pct), anios: e.years as number, objetivo })),
      target_amount: objetivo,
      assumptions: { annual_rate_is_effective: true },
    },
  };
};

const fire: Calculadora = (e) => {
  const ruta = "/calculadoras/fire";
  const falta = faltan(ruta, ["monthly_expenses", e.monthly_expenses]);
  if (falta) return falta;
  const retirada = pct(e.withdrawal_rate_pct);
  const objetivo = objetivoFire({ gastoMensual: e.monthly_expenses as number, retirada });
  const aporta = (e.monthly_contribution ?? 0) > 0;
  const meses = aporta ? mesesHastaObjetivo({ capital: e.initial_capital, aporte: e.monthly_contribution, tasaAnual: pct(e.annual_rate_pct), objetivo }) : null;
  return {
    ok: true,
    ruta,
    datos: {
      capital_needed: redondear(objetivo),
      withdrawal_rate_pct: redondear(retirada * 100),
      years_to_reach: meses === null ? null : redondear(meses / 12, 1),
      years_to_reach_note: !aporta ? "give monthly_contribution to get it" : meses === null ? "not reached within 100 years" : undefined,
    },
  };
};

const comisiones: Calculadora = (e) => {
  const ruta = "/calculadoras/comisiones-fondos";
  const falta = faltan(ruta, ["years", e.years], ["fee_a_pct", e.fee_a_pct], ["fee_b_pct", e.fee_b_pct]);
  if (falta) return falta;
  const r = comisionesFondos({
    capital: e.initial_capital, aporte: e.monthly_contribution, tasaAnual: pct(e.annual_rate_pct), anios: e.years as number,
    comisionA: pct(e.fee_a_pct), comisionB: pct(e.fee_b_pct),
  });
  return {
    ok: true,
    ruta,
    datos: {
      fund_a_final: redondear(r.fondoA.final),
      fund_b_final: redondear(r.fondoB.final),
      cost_of_fund_a_fee_vs_b: redondear(r.coste),
      contributed: redondear(r.fondoA.aportado),
      assumptions: { gross_annual_rate_pct: redondear(pct(e.annual_rate_pct) * 100), fee_subtracted_from_rate: true },
    },
  };
};

const anualizada: Calculadora = (e) => {
  const ruta = "/calculadoras/rentabilidad-anualizada";
  const falta = faltan(ruta, ["initial_capital", e.initial_capital], ["final_amount", e.final_amount], ["years", e.years]);
  if (falta) return falta;
  if ((e.initial_capital as number) <= 0) return { ok: false, faltan: ["initial_capital (must be > 0)"], ruta };
  const cagr = rentabilidadAnualizada({ inicial: e.initial_capital as number, final: e.final_amount as number, anios: e.years as number });
  return { ok: true, ruta, datos: { annualized_return_pct: redondear(cagr * 100, 3) } };
};

export const CALCULADORAS_MCP = {
  compound_interest: interes,
  monthly_savings_goal: ahorroObjetivo,
  fire,
  fund_fees: comisiones,
  annualized_return: anualizada,
} as const satisfies Record<string, Calculadora>;

export type NombreCalculadora = keyof typeof CALCULADORAS_MCP;
export const NOMBRES_CALCULADORAS = Object.keys(CALCULADORAS_MCP) as [NombreCalculadora, ...NombreCalculadora[]];
