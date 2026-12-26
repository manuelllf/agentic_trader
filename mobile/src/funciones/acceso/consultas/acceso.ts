import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Platform } from "react-native";
import { useLocale } from "use-intl";
import { useApi, ErrorApi } from "@/compartido/api/Api";
import { useSesiones } from "@/compartido/sesion/SesionProvider";

// Origen que el servidor acepta para los correos de confirmación y recuperación (la web).
export const ORIGEN_CORREO = "https://vennett.app";

export type ProcedenciaApp = { plataforma: "ios" | "android"; idioma: "es" | "en" };

/** Solo plataforma e idioma de la app: el servidor descarta lo raro sin dar error. */
export function procedenciaApp(os: string, idioma: string): ProcedenciaApp | null {
  const plataforma = os === "ios" ? "ios" : os === "android" ? "android" : null;
  if (!plataforma) return null;
  return { plataforma, idioma: idioma.toLowerCase().startsWith("es") ? "es" : "en" };
}

/** Anota sin bloquear la entrada: si falla, solo queda el aviso en el registro local. */
export async function anotarProcedenciaSilencioso(
  enviar: (cuerpo: ProcedenciaApp) => Promise<unknown>,
  cuerpo: ProcedenciaApp | null,
): Promise<void> {
  if (!cuerpo) return;
  try {
    await enviar(cuerpo);
  } catch (fallo) {
    console.warn("No se pudo anotar la procedencia del alta", fallo);
  }
}

/** Clave de error legible para el formulario, según el código HTTP. */
export function claveDeError(error: unknown): "credenciales" | "muchos" | "cerrado" | "generico" {
  if (error instanceof ErrorApi) {
    if (error.estado === 429) return "muchos";
    if (error.estado === 401 || error.estado === 403) return "credenciales";
    if (error.estado === 503) return "cerrado";
  }
  return "generico";
}

/** Fallo de red o del proveedor al pedir el enlace: se enseña para reintentar. El resto (cuenta inexistente, límites de envío) responde igual que un envío hecho, sin revelar correos. */
export function falloReintentable(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  const estado = (error as { status?: unknown }).status;
  return error.name === "AuthRetryableFetchError" || estado === 0 || typeof estado !== "number" || estado >= 500;
}

/** «listo»: sesión completa. «dos-pasos»: falta el código de la app. «sin_confirmar»: el correo aún no está confirmado. */
export type ResultadoEntrar = "listo" | "dos-pasos" | "sin_confirmar";

export type DestinoEntrar = "/crear" | "/liga";

/** Con la cuenta sin estrategias, entrar lleva a Crear; si la lista no se puede leer, a Liga. */
export async function destinoTrasEntrar(
  leerEstrategias: () => Promise<{ data?: unknown }>,
): Promise<DestinoEntrar> {
  try {
    const { data } = await leerEstrategias();
    return Array.isArray(data) && data.length === 0 ? "/crear" : "/liga";
  } catch {
    return "/liga";
  }
}

/** Lee la lista con el cliente de la liga y decide el destino del login. */
export function useDestinoTrasEntrar() {
  const api = useApi();
  return () => destinoTrasEntrar(() => api.GET("/liga/estrategias"));
}

/** Entrar con correo (cuenta de Supabase, como la web) o con nombre de usuario (servicio de alias). */
export function useEntrar() {
  const api = useApi();
  const sesiones = useSesiones();
  return useMutation({
    mutationFn: async ({ usuario, clave }: { usuario: string; clave: string }): Promise<ResultadoEntrar> => {
      if (usuario.includes("@")) {
        const resultado = await sesiones.entrarConCorreo(usuario.trim(), clave);
        if (resultado === "sin_confirmar") return "sin_confirmar";
        if (resultado === "fallo") throw new ErrorApi(401);
      } else {
        const { data, response } = await api.POST("/liga/entrar", { body: { usuario: usuario.trim(), clave } });
        if (!data) throw new ErrorApi(response.status);
        await sesiones.instalar(data);
      }
      const niveles = await sesiones.niveles();
      return niveles.siguiente === "aal2" && niveles.actual !== "aal2" ? "dos-pasos" : "listo";
    },
  });
}

/** Entrar con Google. Devuelve lo mismo que useEntrar y anota la procedencia sin bloquear. */
export function useEntrarGoogle() {
  const sesiones = useSesiones();
  const api = useApi();
  const idioma = useLocale();
  return useMutation({
    mutationFn: async (): Promise<ResultadoEntrar> => {
      await sesiones.entrarConGoogle();
      // Sin esperar la respuesta: la entrada no aguanta esta llamada.
      void anotarProcedenciaSilencioso(async (cuerpo) => {
        const { response } = await api.POST("/liga/yo/procedencia", { body: cuerpo });
        if (!response.ok) throw new Error(`estado ${response.status}`);
      }, procedenciaApp(Platform.OS, idioma));
      const niveles = await sesiones.niveles();
      return niveles.siguiente === "aal2" && niveles.actual !== "aal2" ? "dos-pasos" : "listo";
    },
  });
}

/** Entrar con Apple (iPhone). Devuelve lo mismo que useEntrar y anota la procedencia sin bloquear. */
export function useEntrarApple() {
  const sesiones = useSesiones();
  const api = useApi();
  const idioma = useLocale();
  return useMutation({
    mutationFn: async (): Promise<ResultadoEntrar> => {
      await sesiones.entrarConApple();
      // Sin esperar la respuesta: la entrada no aguanta esta llamada.
      void anotarProcedenciaSilencioso(async (cuerpo) => {
        const { response } = await api.POST("/liga/yo/procedencia", { body: cuerpo });
        if (!response.ok) throw new Error(`estado ${response.status}`);
      }, procedenciaApp(Platform.OS, idioma));
      const niveles = await sesiones.niveles();
      return niveles.siguiente === "aal2" && niveles.actual !== "aal2" ? "dos-pasos" : "listo";
    },
  });
}

/** Completa el acceso con el código del método elegido (el último usado no hace falta). */
export function useVerificarAcceso(factorId: string | undefined) {
  const sesiones = useSesiones();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (codigo: string) => {
      let activo = factorId
        ? (await sesiones.factoresTotp()).find((f) => f.id === factorId && f.verificado)
        : undefined;
      activo ??= (await sesiones.factoresTotp()).find((f) => f.verificado);
      if (!activo) throw new ErrorApi(401);
      await sesiones.verificarTotp(activo.id, codigo);
      await sesiones.refrescar();
    },
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: ["sesion", "niveles"] });
    },
  });
}

/** Pide la recuperación del segundo factor por correo desde el paso del código. */
export function useSolicitarRecuperacion() {
  const sesiones = useSesiones();
  return useMutation({
    mutationFn: (idioma: "es" | "en") => sesiones.solicitarRecuperacion(idioma),
  });
}

/** Lo que el registro deja hacer ahora: si está abierto y si el correo está libre (como la web). */
export function useEstadoRegistro() {
  const api = useApi();
  return useQuery({
    queryKey: ["acceso", "registro"],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/registro");
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as { registro_abierto: boolean; correo_disponible: boolean };
    },
    staleTime: 60_000,
  });
}

export function useRegistrar() {
  const api = useApi();
  const idioma = useLocale();
  return useMutation({
    mutationFn: async (datos: { email: string; alias: string; clave: string; edad: number; acepta: boolean; turnstile: string }) => {
      const procedencia = procedenciaApp(Platform.OS, idioma);
      const { response } = await api.POST("/liga/registro", {
        body: { email: datos.email, alias: datos.alias, clave: datos.clave, edad: datos.edad, acepta_terminos: datos.acepta, origen: ORIGEN_CORREO, turnstile: datos.turnstile || null, ...(procedencia ? { procedencia } : {}) },
      });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}

/** Vuelve a mandar el correo de confirmación de una cuenta nueva. Misma respuesta exista o no la cuenta. */
export function useReenviarConfirmacion() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({ email, turnstile }: { email: string; turnstile: string }) => {
      const { response } = await api.POST("/liga/registro/reenviar", {
        body: { email: email.trim(), origen: ORIGEN_CORREO, turnstile: turnstile || null },
      });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}

export function useRecuperar() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({ email, turnstile }: { email: string; turnstile: string }) => {
      const { response } = await api.POST("/liga/registro/recuperar", {
        body: { email: email.trim(), origen: ORIGEN_CORREO, turnstile: turnstile || null },
      });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}

/** Manda el enlace de entrada al correo (Supabase, sin crear cuentas nuevas). */
export function useEnlaceAcceso() {
  const sesiones = useSesiones();
  return useMutation({
    mutationFn: async (email: string) => {
      await sesiones.enlaceAcceso(email.trim());
    },
  });
}
