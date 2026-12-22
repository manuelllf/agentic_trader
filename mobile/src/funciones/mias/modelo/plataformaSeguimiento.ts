import { Platform } from "react-native";

// Android sin Seguimiento: Google Play exige cuenta de organización para gestión de carteras.
// Antes de activarlo: docs/agentes/web-y-apps.md, "Seguimiento en Android".
export function seguimientoVisibleEn(sistema: string): boolean {
  return sistema !== "android";
}

export const SEGUIMIENTO_VISIBLE = seguimientoVisibleEn(Platform.OS);
