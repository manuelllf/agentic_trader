import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, errorDeApi, useApi } from "@/compartido/api/Api";

/** Si el resumen del sábado está activo. Requiere sesión. */
export function useResumenAvisos(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "avisos", "resumen"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/avisos");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

export function useCambiarResumen() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (activo: boolean) => {
      const { data, error, response } = await api.PATCH("/liga/avisos/resumen", { body: { activo } });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "avisos", "resumen"] }),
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

/** Manda un aviso de prueba a los dispositivos de la cuenta. */
export function useProbarAvisos() {
  const api = useApi();
  return useMutation({
    mutationFn: async () => {
      const { data, error, response } = await api.POST("/liga/avisos/probar");
      if (!data) throw errorDeApi(response.status, error);
      return data as unknown as { dispositivos: number; ok: number; baja: number; error: number };
    },
  });
}
