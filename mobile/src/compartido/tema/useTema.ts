import { useColorScheme } from "react-native";
import { claro, medidas, oscuro, type ColoresTema } from "@vennett/tokens";

/** Colores del tema más los tokens de navegación y aura editorial compartidos en iOS y Android. */
export type Colores = ColoresTema & {
  /** Pastilla de selección: pulgar del segmentado y pestaña activa. */
  pill: string;
  /** Fondo de la barra de pestañas flotante. */
  nav: string;
  /** Tinta sobre el acento (botones principales). */
  onAccent: string;
  /** Latón editorial sobrio para detalles de honor (#1 del ranking, año 2026 e iconos puntuales). */
  brass: string;
  /** Fondo suave del latón editorial para baldosas de iconos. */
  brassBg: string;
};

export type Tema = { esquema: "claro" | "oscuro"; color: Colores; medidas: typeof medidas };

// Paleta de marca única en iOS y Android: negro OLED con pizarra templada en oscuro y marfil suave en claro.
const OSCURO: Colores = {
  ...oscuro,
  bg: "#000000", surface: "#121617", surface2: "#1B2123", raised: "#1D2326", line: "rgba(180,210,208,0.10)",
  pill: oscuro.accentBg, nav: "#1B2123", onAccent: "#FFFFFF",
  brass: "#D4A359", brassBg: "rgba(212,163,89,0.15)",
};
const CLARO: Colores = {
  ...claro,
  bg: "#F5F6F4", surface: "#FCFDFB", surface2: "#E9ECEA", raised: "#FFFFFF",
  pill: claro.accentBg, nav: "#E9ECEA", onAccent: "#FFFFFF",
  brass: "#9A6B2F", brassBg: "rgba(154,107,47,0.12)",
};

/** Colores y medidas del esquema activo del sistema, coherentes en ambas plataformas. */
export function useTema(): Tema {
  const esquema = useColorScheme() === "dark" ? "oscuro" : "claro";
  return { esquema, color: esquema === "oscuro" ? OSCURO : CLARO, medidas };
}
