import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

// Datos públicos de la liga: no necesitan sesión, así que se pueden ver sin cuenta.

export function usePortada() {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "portada"],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/publico/portada");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

export function useClasificacion() {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "clasificacion"],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/publico/clasificacion");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}

export function useJornada(jornadaId: number | undefined) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "jornada", jornadaId],
    enabled: jornadaId !== undefined,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/publico/jornada/{jornada_id}", {
        params: { path: { jornada_id: jornadaId as number } },
      });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}
