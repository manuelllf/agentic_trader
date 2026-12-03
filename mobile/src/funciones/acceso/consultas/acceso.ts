import { useMutation } from "@tanstack/react-query";
import { useApi, ErrorApi } from "@/compartido/api/Api";
import { useSesiones } from "@/compartido/sesion/SesionProvider";

// Origen que el servidor acepta para los correos de confirmación y recuperación (la web).
export const ORIGEN_CORREO = "https://vennett.app";

/** Clave de error legible para el formulario, según el código HTTP. */
export function claveDeError(error: unknown): "credenciales" | "muchos" | "cerrado" | "generico" {
  if (error instanceof ErrorApi) {
    if (error.estado === 429) return "muchos";
    if (error.estado === 401 || error.estado === 403) return "credenciales";
    if (error.estado === 503) return "cerrado";
  }
  return "generico";
}

export function useEntrar() {
  const api = useApi();
  const sesiones = useSesiones();
  return useMutation({
    mutationFn: async ({ usuario, clave }: { usuario: string; clave: string }) => {
      const { data, response } = await api.POST("/liga/entrar", { body: { usuario: usuario.trim(), clave } });
      if (!data) throw new ErrorApi(response.status);
      await sesiones.instalar(data);
    },
  });
}

export function useRegistrar() {
  const api = useApi();
  return useMutation({
    mutationFn: async (datos: { email: string; alias: string; clave: string; edad: number }) => {
      const { response } = await api.POST("/liga/registro", {
        body: { ...datos, origen: ORIGEN_CORREO, acepta_terminos: true, turnstile: null },
      });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}

export function useRecuperar() {
  const api = useApi();
  return useMutation({
    mutationFn: async (email: string) => {
      const { response } = await api.POST("/liga/registro/recuperar", {
        body: { email: email.trim(), origen: ORIGEN_CORREO, turnstile: null },
      });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}
