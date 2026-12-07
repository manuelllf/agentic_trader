import { createClient } from "@supabase/supabase-js";
import { entorno } from "./entorno";
import { llavero } from "./llavero";

// La sesión vive en el llavero. El adaptador solo traduce al formato que pide Supabase.
export const supabase = createClient(entorno.supabaseUrl, entorno.supabaseClave, {
  auth: {
    storage: {
      getItem: (clave) => llavero.leer(clave),
      setItem: (clave, valor) => llavero.escribir(clave, valor),
      removeItem: (clave) => llavero.borrar(clave),
    },
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // El código de un solo uso (Google y enlace al correo) se canjea en la app; el verificador vive en el llavero.
    flowType: "pkce",
  },
});
