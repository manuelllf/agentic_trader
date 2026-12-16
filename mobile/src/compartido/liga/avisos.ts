import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Platform } from "react-native";
import { errorDeApi, useApi } from "@/compartido/api/Api";
import { notificaciones } from "@/compartido/avisos/puerto";

/** Da de alta el token de envío de este dispositivo en el servidor. */
export function useRegistrarDispositivo() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({ token, plataforma }: { token: string; plataforma: "ios" | "android" }) => {
      const { error, response } = await api.POST("/liga/dispositivos", { body: { token, plataforma } });
      if (!response.ok) throw errorDeApi(response.status, error);
    },
  });
}

export function useQuitarDispositivo() {
  const api = useApi();
  return useMutation({
    mutationFn: async (token: string) => {
      const { error, response } = await api.DELETE("/liga/dispositivos/{token}", { params: { path: { token } } });
      if (!response.ok) throw errorDeApi(response.status, error);
    },
  });
}

/** Marca de error para «esta compilación no puede recibir avisos» (sin id de proyecto de Expo). */
export const SIN_TOKEN = "sin_token";

/** Pide permiso, saca el token de este dispositivo y lo da de alta en el servidor. Devuelve el permiso que queda. */
export function useActivarDispositivo() {
  const registrar = useRegistrarDispositivo();
  return useMutation({
    mutationFn: async (): Promise<"concedido" | "denegado" | "pendiente"> => {
      const permiso = await notificaciones().pedirPermiso();
      if (permiso !== "concedido") return permiso;
      const token = await notificaciones().tokenEnvio();
      if (!token) throw new Error(SIN_TOKEN);
      await registrar.mutateAsync({ token, plataforma: Platform.OS === "ios" ? "ios" : "android" });
      return permiso;
    },
  });
}

/** Los avisos por correo y a qué dirección. Sin dirección, va a la de la cuenta. */
export function useCorreoAvisos() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ activo, correo }: { activo: boolean; correo: string | null }) => {
      const { data, error, response } = await api.PUT("/liga/yo/avisos-correo", { body: { activo, correo } });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "yo"] }),
  });
}
