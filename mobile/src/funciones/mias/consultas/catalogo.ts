import { useQuery } from "@tanstack/react-query";
import { useLocale } from "use-intl";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { CatalogoAmpliadoMias } from "../modelo/tipos";

/** Catálogo ampliado con frases. Comparte caché con Crear y Ficha: se guarda entero, sin recortar. */
export function useCatalogoAmpliadoMias(activa: boolean) {
  const api = useApi();
  const idioma = useLocale() === "en" ? "en" : "es";
  return useQuery({
    queryKey: ["liga", "catalogo", "ampliado", idioma],
    enabled: activa,
    queryFn: async ({ signal }): Promise<CatalogoAmpliadoMias> => {
      const { data, response } = await api.GET(
        "/liga/catalogo",
        { params: { query: { ampliado: true, estilos_nuevos: true } }, signal } as never,
      );
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as CatalogoAmpliadoMias;
    },
    staleTime: 10 * 60_000,
  });
}
