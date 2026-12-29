import { porcentaje, signo } from "@vennett/liga-dominio";

type Idioma = "es" | "en";

/** Un porcentaje sin signo, entero salvo que se pidan decimales: «12 %», como en la cartera. */
export function porcentajeSimple(valor: number, idioma: Idioma, decimales = 0): string {
  return porcentaje(valor, Number.isInteger(valor) ? 0 : decimales, idioma).replace(/^\+/, "");
}

export function cifra(valor: number, idioma: Idioma): string {
  const decimales = Number.isInteger(valor) ? 0 : Number.isInteger(valor * 10) ? 1 : 2;
  return signo(valor, decimales, idioma).replace(/^\+/, "");
}

/** Número sin signo con los decimales pedidos, siempre completos: «1,20» / «1.20». */
export function cifraFija(valor: number, decimales: number, idioma: Idioma): string {
  return signo(valor, decimales, idioma).replace(/^\+/, "");
}
