import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, useApi } from "@/compartido/api/Api";

/** Guarda la edad declarada y acepta los términos vigentes, para completar la cuenta. */
export function useCompletarPerfil() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ edad, aceptar }: { edad: number | null; aceptar: boolean }) => {
      if (edad !== null) {
        const { response } = await api.PUT("/liga/yo/edad", { body: { edad } });
        if (!response.ok) throw new ErrorApi(response.status);
      }
      if (aceptar) {
        const { response } = await api.POST("/liga/yo/terminos");
        if (!response.ok) throw new ErrorApi(response.status);
      }
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "yo"] }),
  });
}
