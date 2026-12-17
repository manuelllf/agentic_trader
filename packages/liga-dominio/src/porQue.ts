// Qué enseña «¿Por qué no está…?» en cada caso. Lo comparten web y app para que no difieran.

export type DatosPorQue = {
  ticker: string;
  motivo: string;
  estado: "entra" | "corte" | "sector" | "regla" | "sin_dato" | "quitada" | "sin_peso" | "foto";
  puesto: number | null;
  nota: number | null;
  reglas: { detalle: string; cumple: boolean; motivo: string | null }[];
};

export type Frase = { clave: string; valores?: Record<string, string | number> } | { texto: string };

export type VistaPorQue = {
  /** Peso que tiene en la cartera, puesto en el que entraría, o fuera. */
  pildora: { peso: number } | { puesto: number } | "fuera";
  sub: Frase;
  linea: Frase;
};

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `peso`: el que tiene en la cartera, o `null`. `formada`: si ya hay cartera de este mes. */
export function vistaPorQue(d: DatosPorQue, peso: number | null, locale: "es" | "en",
                            formada = true): VistaPorQue {
  const fallan = d.reglas.filter((r) => !r.cumple);
  const primero = fallan[0] && mayuscula(fallan[0].motivo ?? d.motivo);
  const fallo: Frase | null = primero === undefined ? null
    : fallan.length === 1 ? { texto: primero }
      : { clave: "app_porque_y_mas", valores: { motivo: primero, count: fallan.length - 1 } };
  const cumple: Frase = d.reglas.length
    ? { clave: "app_porque_cumple", valores: { count: d.reglas.length } }
    : { texto: mayuscula(d.motivo) };
  const soloTicker: Frase = { texto: d.ticker };

  if (peso != null) {
    return { pildora: { peso }, sub: { clave: "app_porque_en_cartera", valores: { ticker: d.ticker } },
             linea: fallo ?? cumple };
  }
  if (d.estado === "regla") return { pildora: "fuera", sub: soloTicker, linea: fallo ?? { texto: mayuscula(d.motivo) } };
  if (d.estado === "entra" && d.puesto != null) {
    return { pildora: { puesto: d.puesto },
             sub: { clave: "app_porque_entraria", valores: { ticker: d.ticker } },
             linea: formada ? { clave: "app_porque_no_este_mes" } : cumple };
  }
  if (d.estado === "corte" && d.puesto != null) {
    return { pildora: "fuera", sub: subPuesto(d.puesto, d.nota, locale), linea: cumple };
  }
  return { pildora: "fuera", sub: soloTicker, linea: { texto: mayuscula(d.motivo) } };
}

export function subPuesto(puesto: number, nota: number | null, locale: "es" | "en"): Frase {
  const n = nota == null ? "-" : new Intl.NumberFormat(locale === "en" ? "en-US" : "es-ES",
    { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(nota);
  return { clave: "app_porque_puesto", valores: { puesto, nota: n } };
}
