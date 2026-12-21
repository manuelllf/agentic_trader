import { z } from "zod";

export const idiomaSchema = z.enum(["es", "en"]).default("es").describe('Language of the content: "es" for Spanish or "en" for English. Default: "es".');

export const redondear = (n: number, decimales = 2): number => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};
