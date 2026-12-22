import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

/** Las estrategias mías con su ventana de cambios abierta. Requiere sesión. */
export function useVentanas(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "ventana"],
    enabled: activa,
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET("/liga/estrategias/ventana", { signal });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 30_000,
  });
}
