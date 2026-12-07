import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import { useSesion } from "@/compartido/sesion/SesionProvider";

// Datos públicos de la liga: sin sesión el servidor omite equipo.id; al entrar se vuelve a pedir con token.

export function useClasificacion() {
  const api = useApi();
  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  return useQuery({
    queryKey: ["liga", "clasificacion", dentro],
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
  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  return useQuery({
    queryKey: ["liga", "jornada", jornadaId, dentro],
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
