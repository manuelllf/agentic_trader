/** Une las notas de la serie evitando repetir la mención a dividendos cuando ya viene en la de efectivo. */
export function pieSerieSinDuplicar({
  textoPocas,
  textoEfectivo,
  textoProvisional,
  textoIncompleta,
  metodologia,
}: {
  textoPocas: string | null;
  textoEfectivo: string | null;
  textoProvisional: string | null;
  textoIncompleta: string | null;
  metodologia: string | null | undefined;
}): string {
  const notaPocas = textoPocas && textoEfectivo
    ? textoPocas.replace(/\s*(Dividendos incluidos|Dividends included)\.\s*$/i, "").trim()
    : textoPocas;
  return [notaPocas, textoEfectivo, textoProvisional, textoIncompleta].filter(Boolean).join(" ") || (metodologia ?? "");
}
