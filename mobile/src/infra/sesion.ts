import * as AppleAuthentication from "expo-apple-authentication";
import * as WebBrowser from "expo-web-browser";
import type { FactorTotp, InscripcionTotp, NivelSesion, Sesiones } from "@/compartido/plataforma/puertos";
import { supabase } from "./supabase";

// Adonde vuelve el enlace del correo y la ventana de Google. Debe estar en la lista de Supabase.
const RETORNO = "vennett://acceso/callback";

// Adaptador del puerto Sesiones: traduce las llamadas de Supabase al puerto de la app.
export const sesiones: Sesiones = {
  entrarConCorreo: async (correo, clave) => {
    const { error } = await supabase.auth.signInWithPassword({ email: correo, password: clave });
    if (!error) return "ok";
    return error.code === "email_not_confirmed" ? "sin_confirmar" : "fallo";
  },
  entrarConGoogle: async () => {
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
    const { error } = await supabase.auth.signInWithOtp({
      email: correo,
      options: { shouldCreateUser: false, emailRedirectTo: RETORNO },
    });
    if (error) throw error;
  },
  canjearCodigo: async (codigo) => {
    const { error } = await supabase.auth.exchangeCodeForSession(codigo);
    if (error) throw error;
  },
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
  niveles: async () => {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    return { actual: (data.currentLevel as NivelSesion | null) ?? null, siguiente: (data.nextLevel as NivelSesion | null) ?? null };
  },
  factoresTotp: async (): Promise<FactorTotp[]> => {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) throw error;
    return data.totp.map((f) => ({ id: f.id, verificado: f.status === "verified" }));
  },
  inscribirTotp: async (): Promise<InscripcionTotp> => {
    // Un alta a medias bloquearía la nueva: se retira antes de empezar otra.
    const { data: lista } = await supabase.auth.mfa.listFactors();
    for (const f of lista?.all ?? []) {
      if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Vennett ${Date.now().toString(36)}` });
    if (error || !data) throw error ?? new Error("mfa_enroll");
    return { id: data.id, qr: data.totp.qr_code, secreto: data.totp.secret };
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
