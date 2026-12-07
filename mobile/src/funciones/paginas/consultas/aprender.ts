import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { CicloAprender, MercadoAprender } from "../modelo/aprender";

/** Lo que Aprender y Cómo funciona enseñan: la jornada en juego y las cifras del método. Son públicas. */
export function useCiclo() {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "aprender", "ciclo"],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/aprender/ciclo");
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as CicloAprender;
    },
    staleTime: 5 * 60_000,
  });
}

export function useMercadoAprender() {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "aprender", "mercado"],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/aprender/mercado");
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as MercadoAprender;
    },
    staleTime: 10 * 60_000,
  });
}

/** Los primeros pasos de la cuenta (apuntarse, crear una estrategia, ver una jornada). Requiere sesión. */
export function usePrimerosPasos(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "yo", "primeros-pasos"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/yo/primeros-pasos");
      if (!data) throw new ErrorApi(response.status);
      return data as { estrategia: boolean; apuntada: boolean; jornada_cerrada: boolean };
    },
    staleTime: 60_000,
  });
}
