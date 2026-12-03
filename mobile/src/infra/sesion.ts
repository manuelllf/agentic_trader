import type { Sesiones } from "@/compartido/plataforma/puertos";
import { supabase } from "./supabase";

// Adaptador del puerto Sesiones: traduce las llamadas de Supabase al puerto de la app.
export const sesiones: Sesiones = {
  obtener: async () => (await supabase.auth.getSession()).data.session,
  escuchar: (avisar) => {
    const { data } = supabase.auth.onAuthStateChange((_evento, sesion) => avisar(sesion));
    return () => data.subscription.unsubscribe();
  },
  instalar: async ({ access_token, refresh_token }) => {
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    if (error) throw error;
  },
  cerrar: async () => {
    await supabase.auth.signOut();
  },
  cambiarClave: async (clave) => {
    const { error } = await supabase.auth.updateUser({ password: clave });
    if (error) throw error;
  },
};
