import { useColorScheme } from "react-native";
import { claro, medidas, oscuro, type ColoresTema } from "@vennett/tokens";

/** Colores del tema más los tokens de navegación y aura editorial compartidos en iOS y Android. */
export type Colores = ColoresTema & {
  /** Pastilla de selección: pulgar del segmentado y pestaña activa. */
  pill: string;
  /** Fondo de la barra de pestañas flotante. */
  nav: string;
  /** Tinta sobre el acento (iconos sobre cápsula). */
  onAccent: string;
  /** Latón editorial sobrio para detalles de honor (#1 del ranking, año 2026 e iconos puntuales). */
  brass: string;
  /** Fondo suave del latón editorial para baldosas de iconos. */
  brassBg: string;
};

export type Tema = { esquema: "claro" | "oscuro"; color: Colores; medidas: typeof medidas };

// Paleta alineada con .tel y .tel[data-t=cla] de la maqueta aprobada.
const OSCURO: Colores = {
  ...oscuro,
  bg: "#000000",
  surface: "#121617",
  surface2: "#1B2123",
  raised: "#262E31",
  line: "rgba(180,210,208,0.12)",
  line2: "#3A4346",
  ink: "#F3F4F4",
  ink2: "#C9CDD1",
  muted: "#9AA1A8",
  accent: "#4FA39D",
  accentBg: "rgba(79,163,157,0.17)",
  btn: "#4FA39D",
  btnInk: "#03110F",
  good: "#5CC98A",
  bad: "#F08A7E",
  pillGood: "#1F9D45",
  pillBad: "#D8372D",
  pill: "rgba(79,163,157,0.17)",
  nav: "#1B2123",
  onAccent: "#FFFFFF",
  brass: "#D4A359",
  brassBg: "rgba(212,163,89,0.15)",
};

const CLARO: Colores = {
  ...claro,
  bg: "#F5F6F4",
  surface: "#FFFFFF",
  surface2: "#E6EAE8",
  raised: "#FFFFFF",
  line: "rgba(20,40,38,0.13)",
  line2: "#C3CBC9",
  ink: "#111315",
  ink2: "#41464C",
  muted: "#606A72",
  accent: "#0B6E68",
  accentBg: "#DDEEEC",
  btn: "#0B6E68",
  btnInk: "#FFFFFF",
  good: "#12804A",
  bad: "#B93427",
  pillGood: "#12804A",
  pillBad: "#C0392B",
  pill: "#DDEEEC",
  nav: "#E6EAE8",
  onAccent: "#FFFFFF",
  brass: "#8E6127",
  brassBg: "rgba(142,97,39,0.12)",
};

/** Colores y medidas del esquema activo del sistema, coherentes en ambas plataformas. */
export function useTema(): Tema {
  const esquema = useColorScheme() === "dark" ? "oscuro" : "claro";
  return { esquema, color: esquema === "oscuro" ? OSCURO : CLARO, medidas };
}
