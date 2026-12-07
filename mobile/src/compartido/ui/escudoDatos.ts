/** Forma, dibujo y colores de un escudo: los mismos campos que liga.estrategias. */
export type FormaEscudo = "circulo" | "escudo" | "hexagono";
export type DibujoEscudo = "liso" | "mitades" | "diagonal" | "franja";

export type EscudoValor = {
  forma: FormaEscudo;
  dibujo: DibujoEscudo;
  color1: string;
  color2?: string | null;
  iniciales?: string | null;
};

/** Trazo de cada forma en un cuadro de 40 × 40 (copia de la web). */
export const FORMAS: Record<FormaEscudo, string> = {
  circulo: "M20 1.5a18.5 18.5 0 1 1 0 37a18.5 18.5 0 1 1 0-37Z",
  escudo: "M20 1.5 37 7v12c0 10-7.5 16.5-17 19.5C10.5 35.5 3 29 3 19V7Z",
  hexagono: "M20 1.5 36.5 11v18L20 38.5 3.5 29V11Z",
};

/** Baldosa de esquinas suaves: la forma de los escudos en las listas (copia de la web). */
export const BALDOSA = "M12 2.5h16a9.5 9.5 0 0 1 9.5 9.5v16a9.5 9.5 0 0 1-9.5 9.5H12A9.5 9.5 0 0 1 2.5 28V12A9.5 9.5 0 0 1 12 2.5Z";

/** Paleta libre del editor de escudo (copia de la web). */
export const PALETA = [
  "#0B6E68", "#1D3A6E", "#3D8BD9", "#2F7D57", "#8FBF3F", "#F2C94C", "#E4572E",
  "#C0392B", "#8B1E3F", "#7A5C3E", "#5B6470", "#141414", "#FFFFFF",
] as const;

/** Luminancia relativa (WCAG) para elegir las iniciales en tinta clara u oscura. */
export function luminancia(hex: string): number {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  if (!Number.isFinite(n) || hex.length !== 7) return 0.5;
  const lineal = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lineal((n >> 16) & 255) + 0.7152 * lineal((n >> 8) & 255) + 0.0722 * lineal(n & 255);
}

/** Escudo que llega de la API: sus textos de forma y dibujo se tratan como los valores conocidos. */
export function escudoDeApi(e: { forma: string; dibujo: string; color1: string; color2?: string | null; iniciales?: string | null }): EscudoValor {
  return { ...e, forma: e.forma as FormaEscudo, dibujo: e.dibujo as DibujoEscudo };
}

/** Escudo al azar para una estrategia nueva: nunca dos colores iguales. */
export function escudoAleatorio(): EscudoValor {
  const formas: FormaEscudo[] = ["circulo", "escudo", "hexagono"];
  const dibujos: DibujoEscudo[] = ["liso", "mitades", "diagonal", "franja"];
  const elegir = <T,>(lista: readonly T[]): T => lista[Math.floor(Math.random() * lista.length)] as T;
  const color1 = elegir(PALETA);
  let color2 = elegir(PALETA);
  while (color2 === color1) color2 = elegir(PALETA);
  return { forma: elegir(formas), dibujo: elegir(dibujos), color1, color2, iniciales: "" };
}

/** Ajuste del glifo α, que es una minúscula sin astil y se ve más pequeña (copia de la web). */
export const AJUSTE_GLIFO: Record<string, { escala: number; dy: number }> = {
  "α": { escala: 1.22, dy: 0.6 },
};
