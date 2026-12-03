import { useQuery } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

/** Datos de la cuenta (alias, plan). Requiere sesión. */
export function useYo(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "yo"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/yo");
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 60_000,
  });
}
