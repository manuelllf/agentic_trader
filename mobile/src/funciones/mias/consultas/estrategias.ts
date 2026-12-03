import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

/** Las estrategias de la cuenta. Requiere sesión; sin ella el servidor responde 401. */
export function useMisEstrategias(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "estrategias"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/estrategias");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}
