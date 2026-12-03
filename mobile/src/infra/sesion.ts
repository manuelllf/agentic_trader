import type { Sesiones } from "@/compartido/plataforma/puertos";
import { supabase } from "./supabase";

// Adaptador del puerto Sesiones: traduce las llamadas de Supabase al puerto de la app.
export const sesiones: Sesiones = {
  obtener: async () => (await supabase.auth.getSession()).data.session,
  escuchar: (avisar) => {
    const { data } = supabase.auth.onAuthStateChange((_evento, sesion) => avisar(sesion));
    return () => data.subscription.unsubscribe();
  },
};
