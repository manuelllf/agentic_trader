import { useQuery } from "@tanstack/react-query";
import type { components } from "@vennett/liga-contrato/liga";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { PerfilCartera } from "./FrenteMercado";

export type EmpresaPreview = components["schemas"]["EmpresaPreviewOut"] & { corto?: string | null };
type RecetaApi = components["schemas"]["RecetaOut"];

export type PreviewReceta = { elegidas: EmpresaPreview[]; perfil: PerfilCartera | null };

/** Empresas que entrarían hoy con una receta guardada y su perfil frente al mercado (Mías y ficha). */
export function usePreviewReceta(estrategiaId: string, receta: RecetaApi | null | undefined, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "mias", "preview", estrategiaId, receta?.id ?? null],
    enabled: Boolean(activa && receta),
    queryFn: async (): Promise<PreviewReceta> => {
      if (!receta) return { elegidas: [], perfil: null };
      const reglas = (receta.reglas ?? []).map((r) => ({
        clave: String(r.clave ?? ""),
        params: (r.params ?? {}) as Record<string, unknown>,
      }));
      const { data, response } = await api.POST("/liga/seleccion/preview", {
        body: {
          reglas,
          excluidas: receta.excluidas ?? [],
          pesos: receta.pesos ?? {},
          n_empresas: receta.n_empresas,
          reparto: receta.reparto,
          max_por_sector: receta.max_por_sector,
          muro: false,
          usar_frescas: false,
        },
      });
      if (!data) throw new ErrorApi(response.status);
      return {
        elegidas: (data.elegidas ?? []) as EmpresaPreview[],
        perfil: (data.perfil ?? null) as PerfilCartera | null,
      };
    },
    staleTime: 5 * 60_000,
  });
}
