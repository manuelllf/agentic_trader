import { requireOptionalNativeModule } from "expo-modules-core";

type Nativo = { guardar(json: string | null): boolean };

// Módulo nativo en iOS (WidgetKit / App Group) y Android (Glance); en Expo Go o tests devuelve null.
const nativo = requireOptionalNativeModule<Nativo>("VennettWidgets");

/** Guarda la instantánea que leen los widgets y les pide que se repinten. Null: sin sesión. */
export function guardarInstantanea(json: string | null): boolean {
  return nativo ? nativo.guardar(json) : false;
}
