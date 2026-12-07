import type { CSSProperties } from "react";
import type { EscudoValor } from "./Escudo";

const GRIS_NEUTRO = "#7B8688";

/** Color dominante del escudo para el halo ambiental. */
export function tinteEscudo(escudo: Pick<EscudoValor, "color1" | "color2" | "dibujo">): string {
  const c1 = (escudo.color1 || "").toUpperCase();
  if (c1 === "#FFFFFF" || c1 === "#141414") {
    return escudo.dibujo === "liso" ? GRIS_NEUTRO : escudo.color2 || GRIS_NEUTRO;
  }
  return escudo.color1 || GRIS_NEUTRO;
}

type Props = {
  colorHex?: string;
  intenso?: boolean;
  pagina?: boolean;
  base?: boolean;
};

/** Halo ambiental radial superior portado de la app para teñir el fondo sin ensuciar el texto. */
export function HaloAmbiental({ colorHex, intenso = false, pagina = false, base = false }: Props) {
  const clases = [
    "halo-ambiental",
    base ? "base" : "propio",
    intenso ? "intenso" : "",
    pagina ? "pagina" : "",
  ].filter(Boolean).join(" ");
  const estilo = colorHex ? ({ "--halo-color": colorHex } as CSSProperties) : undefined;
  return <div className={clases} style={estilo} aria-hidden="true" />;
}
