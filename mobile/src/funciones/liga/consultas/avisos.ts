import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

/** Cuántos avisos quedan sin leer, para el número de la campana. Requiere sesión. */
export function useAvisosSinLeer(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "avisos", "sin-leer"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/avisos/lista");
      if (!data) throw new ErrorApi(response.status);
      return data.sin_leer;
    },
    staleTime: 60_000,
  });
}
