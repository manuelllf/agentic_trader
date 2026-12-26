import * as AppleAuthentication from "expo-apple-authentication";
import * as WebBrowser from "expo-web-browser";
import type {
  FactorTotp, InscripcionTotp, NivelSesion, ResultadoSolicitarRecuperacion, Sesiones,
} from "@/compartido/plataforma/puertos";
import { supabase, almacenSesion, claveSesionSupabase } from "./supabase";

// La raíz de la app fija la dirección de la API al montar el adaptador (sin leer el
// entorno aquí, el módulo se puede probar sin cargar la configuración de la app).
let urlApi = "";
export function fijarUrlApi(url: string) {
  urlApi = url.replace(/\/+$/, "");
}

// Adonde vuelve el enlace del correo y la ventana de Google. Debe estar en la lista de Supabase.
const RETORNO = "vennett://acceso/callback";

// En Android el mismo código llega a la vez por Google y por el router: de un solo uso, se canjea una sola vez.
let canje: { codigo: string; promesa: Promise<void> } | null = null;

// Al salir, de la sesión guardada se leen el token de acceso (para revocar en el servidor
// al final) y el de refresco (que queda retirado en memoria: ningún refresco que ya iba en
// marcha puede resucitarla después). Quien borra la sesión del llavero es la librería (ver
// signOutLocalConRedControlada); nuestra parte es solo su red y ese retiro por token.
async function sesionGuardada(): Promise<{ acceso: string | null; refresco: string | null }> {
  try {
    const guardada = await almacenSesion.getItem(claveSesionSupabase);
    const sesion = JSON.parse(guardada ?? "null") as { access_token?: string; refresh_token?: string } | null;
    return { acceso: sesion?.access_token ?? null, refresco: sesion?.refresh_token ?? null };
  } catch {
    return { acceso: null, refresco: null };
  }
}

// Import junto al cierre (no en la cabecera) para que la fusión con las pantallas 2FA, que toca la cabecera, sea automática.
// eslint-disable-next-line import/first
import { empezarCierreRed, retirarTokenRefresco, retirarTokensVistos, terminarCierreRed } from "./redCierre";

// El cierre es una sola promesa compartida: una segunda pulsación la reutiliza y todo
// ingreso (contraseña, Google, Apple, enlace, setSession) la espera antes de empezar,
// para que nada de la sesión vieja pueda correr después de guardada la nueva.
let cierre: Promise<void> | null = null;

async function esperarCierre(): Promise<void> {
  if (cierre) await cierre;
}

// La librería hace el cierre entero (sesión, usuario, verificadores y su índice) con su
// signOut local esperado; nuestra parte es solo su red (ver fetchSupabase en supabase.ts):
// con ella controlada, ese signOut acaba al momento en cualquier estado de la red. Devuelve
// true si el signOut lanzó (la librería quita la sesión y, si al quitarla algo falló, relanza
// tras intentar el logout); el error que solo devuelve sin lanzar es el de una sesión ya
// quitada por un refresco rechazado, y ahí manda la comprobación del almacén.
async function signOutLocalConRedControlada(): Promise<boolean> {
  empezarCierreRed();
  let lanzo = false;
  try {
    await supabase.auth.signOut({ scope: "local" }).catch(() => {
      lanzo = true;
    });
  } finally {
    terminarCierreRed();
  }
  return lanzo;
}

async function cerrarSesion(): Promise<void> {
  // Sin olvidar el canje, repetir el enlace tras salir daría éxito sin sesión.
  canje = null;
  const guardada = await sesionGuardada();
  // El refresco de esta sesión queda retirado antes de cerrar, y con él todos los que este
  // proceso ha visto desde el último cierre (también uno anterior de la misma sesión, rotado
  // justo antes): ningún refresco viejo en marcha (lectura lenta o tick del temporizador)
  // puede guardar la sesión otra vez.
  retirarTokenRefresco(guardada.refresco);
  retirarTokensVistos();
  const tokenViejo = guardada.acceso;
  let fallo = await signOutLocalConRedControlada();
  const sigueGuardada = async () => (await almacenSesion.getItem(claveSesionSupabase)) !== null;
  // Al resolver, el almacén tiene que estar vacío y sin fallos al quitar: si la sesión sigue
  // (p. ej. el llavero falló al borrar), se reintenta una vez y, si sigue o falló, se avisa
  // en vez de fingir la salida.
  if (fallo || (await sigueGuardada())) {
    fallo = (await signOutLocalConRedControlada()) || fallo;
  }
  if (fallo || (await sigueGuardada())) {
    throw new Error("cerrar_sesion_fallida");
  }
  // Revocar en el servidor con el token viejo, en segundo plano: con red se revoca
  // como siempre; sin red o en silencio queda el intento hecho y nadie espera.
  if (tokenViejo) {
    void supabase.auth.admin.signOut(tokenViejo, "global").catch(() => undefined);
  }
}

// Adaptador del puerto Sesiones: traduce las llamadas de Supabase al puerto de la app.
export const sesiones: Sesiones = {
  entrarConCorreo: async (correo, clave) => {
    await esperarCierre();
    const { error } = await supabase.auth.signInWithPassword({ email: correo, password: clave });
    if (!error) return "ok";
    return error.code === "email_not_confirmed" ? "sin_confirmar" : "fallo";
  },
  entrarConGoogle: async () => {
    await esperarCierre();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: RETORNO, skipBrowserRedirect: true },
    });
    if (error || !data.url) throw error ?? new Error("oauth_sin_url");
    const resultado = await WebBrowser.openAuthSessionAsync(data.url, RETORNO);
    if (resultado.type !== "success") throw new Error("oauth_cancelado");
    const codigo = new URL(resultado.url).searchParams.get("code");
    if (!codigo) throw new Error("oauth_sin_codigo");
    await sesiones.canjearCodigo(codigo);
  },
  entrarConApple: async () => {
    await esperarCierre();
    let credencial: AppleAuthentication.AppleAuthenticationCredential;
    try {
      credencial = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      });
    } catch (fallo) {
      if ((fallo as { code?: string }).code === "ERR_REQUEST_CANCELED") throw new Error("oauth_cancelado");
      throw fallo;
    }
    if (!credencial.identityToken) throw new Error("oauth_sin_codigo");
    const { error } = await supabase.auth.signInWithIdToken({ provider: "apple", token: credencial.identityToken });
    if (error) throw error;
  },
  enlaceAcceso: async (correo) => {
    await esperarCierre();
    const { error } = await supabase.auth.signInWithOtp({
      email: correo,
      options: { shouldCreateUser: false, emailRedirectTo: RETORNO },
    });
    if (error) throw error;
  },
  canjearCodigo: async (codigo) => {
    await esperarCierre();
    if (canje?.codigo === codigo) return canje.promesa;
    const promesa = (async () => {
      const { error } = await supabase.auth.exchangeCodeForSession(codigo);
      if (error) throw error;
    })();
    canje = { codigo, promesa };
    try {
      await promesa;
    } catch (error) {
      if (canje?.codigo === codigo) canje = null;
      throw error;
    }
  },
  obtener: async () => (await supabase.auth.getSession()).data.session,
  escuchar: (avisar) => {
    const { data } = supabase.auth.onAuthStateChange((_evento, sesion) => avisar(sesion));
    return () => data.subscription.unsubscribe();
  },
  instalar: async ({ access_token, refresh_token }) => {
    await esperarCierre();
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    if (error) throw error;
  },
  cerrar: () => {
    if (!cierre) {
      cierre = cerrarSesion().finally(() => {
        cierre = null;
      });
    }
    return cierre;
  },
  olvidarCodigos: () => {
    canje = null;
  },
  cambiarClave: async (clave) => {
    const { error } = await supabase.auth.updateUser({ password: clave });
    if (error) throw error;
  },
  niveles: async () => {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    return { actual: (data.currentLevel as NivelSesion | null) ?? null, siguiente: (data.nextLevel as NivelSesion | null) ?? null };
  },
  factoresTotp: async (): Promise<FactorTotp[]> => {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw error;
    return data.all.map((f) => ({
      id: f.id,
      verificado: f.status === "verified",
      nombre: f.friendly_name?.trim() ? f.friendly_name.trim() : null,
      creadaEn: f.created_at ?? null,
    }));
  },
  inscribirTotp: async (nombre: string): Promise<InscripcionTotp> => {
    // Un alta a medias bloquearía la nueva: se retira antes de empezar otra.
    const { data: lista } = await supabase.auth.mfa.listFactors();
    for (const f of lista?.all ?? []) {
      if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const recortado = nombre.trim().slice(0, 30);
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: recortado || `Vennett ${Date.now().toString(36)}`,
    });
    if (error || !data) throw error ?? new Error("mfa_enroll");
    return { id: data.id, qr: data.totp.qr_code, secreto: data.totp.secret };
  },
  solicitarRecuperacion: async (idioma): Promise<ResultadoSolicitarRecuperacion> => {
    const sesion = (await supabase.auth.getSession()).data.session;
    try {
      const res = await fetch(`${urlApi}/liga/recuperacion/solicitar`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept-Language": idioma,
          ...(sesion ? { Authorization: `Bearer ${sesion.access_token}` } : {}),
        },
        body: "{}",
      });
      const datos = (await res.json().catch(() => null)) as
        { lista_en?: string; detail?: string | { lista_en?: string } } | null;
      if (res.ok) return { estado: "ok", listaEn: datos?.lista_en };
      if (res.status === 403) return { estado: "admin" };
      if (res.status === 409 && typeof datos?.detail === "object" && datos.detail?.lista_en) {
        return { estado: "pendiente", listaEn: datos.detail.lista_en };
      }
      return {
        estado: "error",
        mensaje: typeof datos?.detail === "string" ? datos.detail : "",
      };
    } catch {
      return { estado: "error", mensaje: "" };
    }
  },
  verificarTotp: async (factorId, codigo) => {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: codigo });
    if (error) throw error;
  },
  desinscribirTotp: async (factorId) => {
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) throw error;
  },
  refrescar: async () => {
    await supabase.auth.refreshSession();
  },
  asistentesConectados: async () => {
    const { data, error } = await supabase.auth.oauth.listGrants();
    if (error || !Array.isArray(data)) throw error ?? new Error("asistentes_sin_lista");
    return data.map((grant) => ({
      clientId: grant.client.id,
      nombre: grant.client.name?.trim() ? grant.client.name : null,
      conectadoEn: grant.granted_at,
    }));
  },
  desconectarAsistente: async (clientId) => {
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
    if (error) throw error;
  },
};
