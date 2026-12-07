import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

/** Copia una estrategia ajena a Mis estrategias, como borrador (pantalla 19). Devuelve su id. */
export function useCopiarEstrategia() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<string | null> => {
      const { data, response } = await api.POST("/liga/estrategias/{id}/copiar", { params: { path: { id } } });
      if (!response.ok) throw new ErrorApi(response.status);
      return data?.id ?? null;
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "estrategias"] }),
  });
}

/** Reporta una estrategia por un motivo (pantalla 19). */
export function useReportarEstrategia() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({ id, motivo }: { id: string; motivo: string }) => {
      const { response } = await api.POST("/liga/reportes", { body: { tipo: "estrategia", objeto_id: id, motivo } });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}
