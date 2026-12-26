import { reescribirRetorno } from "@/funciones/acceso";

// El enlace del correo vuelve a vennett://acceso/callback (registrado en Supabase), pero la pantalla es /callback: sin esto el router abre «no encontrada».
// En iOS Google va por ASWebAuthenticationSession y Apple por token nativo, así que ninguno pasa por esta reescritura.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return reescribirRetorno(path) ?? path;
}
