import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { BorradorNuevaApi } from "../modelo/tipos";

/** Borrador «nueva» guardado en el servidor para mostrarlo en Mías si tiene contenido. */
export function useBorradorNueva(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "borrador", "nueva"],
    enabled: activa,
    queryFn: async ({ signal }): Promise<BorradorNuevaApi | null> => {
      const { data, response } = await api.GET("/liga/borradores/{clave}", {
        params: { path: { clave: "nueva" } },
        signal,
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new ErrorApi(response.status);
      return data ?? null;
    },
    staleTime: 30_000,
  });
}

/** Borra el borrador «nueva» del servidor. */
export function useBorrarBorradorNueva() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (revision: number) => {
      const { response } = await api.DELETE("/liga/borradores/{clave}", {
        params: { path: { clave: "nueva" }, query: { revision } },
      });
      if (!response.ok && response.status !== 404) throw new ErrorApi(response.status);
    },
    onSuccess: () => {
      cliente.invalidateQueries({ queryKey: ["liga", "borrador", "nueva"] });
    },
  });
}
