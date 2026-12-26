import { createClient } from "@supabase/supabase-js";
import { entorno } from "./entorno";
import { llavero } from "./llavero";
import { apuntarTokenRefresco, fetchSupabase } from "./redCierre";

// La sesión vive en el llavero. El adaptador solo traduce al formato que pide Supabase.
// De paso apunta el refresh token de cada sesión leída o escrita (solo en memoria, sin
// registrarlo): al cerrar se retiran todos los vistos, no solo el que quede guardado.
function apuntarSesion(valor: string | null): void {
  if (!valor) return;
  try {
    apuntarTokenRefresco((JSON.parse(valor) as { refresh_token?: unknown }).refresh_token);
  } catch {
    // No es una sesión (un verificador PKCE): nada que apuntar.
  }
}

export const almacenSesion = {
  getItem: async (clave: string) => {
    const valor = await llavero.leer(clave);
    apuntarSesion(valor);
    return valor;
  },
  setItem: async (clave: string, valor: string) => {
    apuntarSesion(valor);
    await llavero.escribir(clave, valor);
  },
  removeItem: (clave: string) => llavero.borrar(clave),
};
// La misma clave que calcula supabase-js por defecto para esta URL: hace falta para
// leer el token viejo al salir y comprobar que el almacén quedó vacío (ver cerrar en sesion.ts).
export const claveSesionSupabase = `sb-${new URL(entorno.supabaseUrl).hostname.split(".")[0]}-auth-token`;

export const supabase = createClient(entorno.supabaseUrl, entorno.supabaseClave, {
  // Nuestro fetch manda en la red de la librería solo mientras se cierra (ver redCierre.ts).
  global: { fetch: fetchSupabase },
  auth: {
    storage: almacenSesion,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // El código de un solo uso (Google y enlace al correo) se canjea en la app; el verificador vive en el llavero.
    flowType: "pkce",
  },
});
