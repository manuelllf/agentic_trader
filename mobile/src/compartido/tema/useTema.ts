import { useColorScheme } from "react-native";
import { claro, medidas, oscuro, type ColoresTema } from "@vennett/tokens";

export type Tema = { esquema: "claro" | "oscuro"; color: ColoresTema; medidas: typeof medidas };

/** Colores y medidas del esquema activo del sistema. Sin preferencia propia en v1. */
export function useTema(): Tema {
  const esquema = useColorScheme() === "dark" ? "oscuro" : "claro";
  return { esquema, color: esquema === "oscuro" ? oscuro : claro, medidas };
}
