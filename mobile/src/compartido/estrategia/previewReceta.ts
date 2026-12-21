import { useQuery } from "@tanstack/react-query";
import type { components } from "@vennett/liga-contrato/liga";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { PerfilCartera } from "./FrenteMercado";

export type EmpresaPreview = components["schemas"]["EmpresaPreviewOut"] & { corto?: string | null };
type RecetaApi = components["schemas"]["RecetaOut"];

export type PreviewReceta = { elegidas: EmpresaPreview[]; perfil: PerfilCartera | null };

/** Cuerpo que se envía al servidor para calcular la cartera que entraría hoy. */
export function cuerpoPreviewReceta(receta: RecetaApi) {
  return {
    reglas: (receta.reglas ?? []).map((r) => ({
      clave: String(r.clave ?? ""),
      params: (r.params ?? {}) as Record<string, unknown>,
    })),
    excluidas: receta.excluidas ?? [],
    pesos: receta.pesos ?? {},
    n_empresas: receta.n_empresas,
    reparto: receta.reparto,
    max_por_sector: receta.max_por_sector,
    muro: false,
    usar_frescas: false,
  };
}

/** La clave lleva el contenido: misma receta comparte caché; receta editada calcula de nuevo. */
export function clavePreviewReceta(estrategiaId: string, receta: RecetaApi | null | undefined) {
  return ["liga", "mias", "preview", estrategiaId, receta ? JSON.stringify(cuerpoPreviewReceta(receta)) : null] as const;
}

/** Empresas que entrarían hoy con una receta guardada y su perfil frente al mercado (Mías y ficha). */
export function usePreviewReceta(estrategiaId: string, receta: RecetaApi | null | undefined, activa: boolean) {
  const api = useApi();
  const cuerpo = receta ? cuerpoPreviewReceta(receta) : null;
  return useQuery({
    queryKey: clavePreviewReceta(estrategiaId, receta),
    enabled: Boolean(activa && receta),
    queryFn: async (): Promise<PreviewReceta> => {
      if (!cuerpo) return { elegidas: [], perfil: null };
      const { data, response } = await api.POST("/liga/seleccion/preview", { body: cuerpo });
      if (!data) throw new ErrorApi(response.status);
      return {
        elegidas: (data.elegidas ?? []) as EmpresaPreview[],
        perfil: (data.perfil ?? null) as PerfilCartera | null,
      };
    },
    staleTime: 5 * 60_000,
  });
}
