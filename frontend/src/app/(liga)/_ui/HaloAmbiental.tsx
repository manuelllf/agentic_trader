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

const ES_HEX = /^#[0-9A-F]{6}$/i;

/** Interpola dos colores hex en RGB lineal para el fundido al deslizar escudos. */
export function mezclarColorHex(a: string, b: string, t: number): string {
  const f = Math.max(0, Math.min(1, t));
  if (!ES_HEX.test(a)) return ES_HEX.test(b) ? b.toUpperCase() : GRIS_NEUTRO;
  if (!ES_HEX.test(b) || f === 0) return a.toUpperCase();
  if (f === 1) return b.toUpperCase();
  const na = parseInt(a.slice(1), 16);
  const nb = parseInt(b.slice(1), 16);
  const canal = (shift: number) =>
    Math.round(((na >> shift) & 255) * (1 - f) + ((nb >> shift) & 255) * f)
      .toString(16)
      .padStart(2, "0");
  return `#${canal(16)}${canal(8)}${canal(0)}`.toUpperCase();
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
