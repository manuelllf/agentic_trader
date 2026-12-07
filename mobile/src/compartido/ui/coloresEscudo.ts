import type { EscudoValor } from "@/compartido/ui/escudoDatos";

const GRIS_NEUTRO = "#7B8688";

/** Color dominante del escudo para el halo y el degradado de la curva (maqueta `tinte()`). */
export function tinteEscudo(escudo: Pick<EscudoValor, "color1" | "color2" | "dibujo">): string {
  const c1 = (escudo.color1 || "").toUpperCase();
  if (c1 === "#FFFFFF" || c1 === "#141414") {
    return escudo.dibujo === "liso" ? GRIS_NEUTRO : escudo.color2 || GRIS_NEUTRO;
  }
  return escudo.color1 || GRIS_NEUTRO;
}

/** Convierte un color `#RRGGBB` en `[r, g, b]`. Si es inválido devuelve el gris neutro. */
export function hexARgb(hex: string): [number, number, number] {
  const limpio = hex.replace("#", "").trim();
  if (limpio.length !== 6) return [123, 134, 136];
  const r = Number.parseInt(limpio.slice(0, 2), 16);
  const g = Number.parseInt(limpio.slice(2, 4), 16);
  const b = Number.parseInt(limpio.slice(4, 6), 16);
  if (![r, g, b].every(Number.isFinite)) return [123, 134, 136];
  return [r, g, b];
}

function rgbAHex(r: number, g: number, b: number): string {
  const parte = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${parte(r)}${parte(g)}${parte(b)}`;
}

/** Interpola el color del halo según la posición fraccionaria del paginador horizontal. */
export function mezclarColores(colores: readonly string[], posicion: number): string {
  if (colores.length === 0) return GRIS_NEUTRO;
  const x = Math.max(0, Math.min(colores.length - 1, posicion));
  const i = Math.floor(x);
  const t = x - i;
  const a = hexARgb(colores[i]!);
  const b = hexARgb(colores[i + 1] ?? colores[i]!);
  return rgbAHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}
