import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "use-intl";
import { ErrorApi, useApi } from "@/compartido/api/Api";
import type { Catalogo, ContenidoBorrador, EmpresaBusqueda, Mercado, PreviewSeleccion, Receta } from "../modelo/tipos";

// La clave del borrador de quien todavía no ha creado su estrategia (el servidor la vincula al apuntarse).
const CLAVE_NUEVA = "nueva";

/** El catálogo de reglas, criterios y repartos. Cambia pocas veces: se guarda largo rato. */
export function useCatalogo() {
  const api = useApi();
  // Los títulos de las reglas vienen en el idioma de la petición: el idioma va en la clave.
  const idioma = useLocale() === "en" ? "en" : "es";
  return useQuery({
    queryKey: ["liga", "catalogo", idioma],
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/catalogo");
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as Catalogo;
    },
    staleTime: 10 * 60_000,
  });
}

/** Una estrategia propia, para editarla. Requiere sesión. */
export function useEstrategiaPropia(id: string, activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "estrategias", id],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/estrategias/{id}", { params: { path: { id } } });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
    staleTime: 0,
  });
}

/** La receta vigente de una estrategia (de su ficha). Null si todavía no tiene. */
export function useRecetaDeEstrategia(id: string, activa: boolean) {
  const api = useApi();
  return useQuery({
    // Clave propia para no pisar la caché completa de useFicha(["liga", "ficha", id]).
    queryKey: ["liga", "ficha-receta", id],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/fichas/{id}", { params: { path: { id } } });
      if (!data) throw new ErrorApi(response.status);
      return (data.receta ?? null) as unknown as Receta | null;
    },
    staleTime: 0,
    meta: { persistir: false },
  });
}

/** Cuántas empresas pasa cada regla en la última foto del mercado. Requiere sesión. */
export function useMercado(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "catalogo", "mercado"],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/catalogo/mercado");
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as Mercado;
    },
    staleTime: 5 * 60_000,
  });
}

/** El borrador guardado en el servidor, o null si no hay. Requiere sesión. */
export function useBorrador(activa: boolean) {
  const api = useApi();
  return useQuery({
    queryKey: ["liga", "borrador", CLAVE_NUEVA],
    enabled: activa,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/borradores/{clave}", { params: { path: { clave: CLAVE_NUEVA } } });
      if (response.status === 404) return null;
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as { revision: number; contenido: ContenidoBorrador } | null;
    },
    staleTime: 0,
    gcTime: 0,
  });
}

/** Guarda el borrador con la revisión que tenía. Devuelve la revisión nueva. */
export function useGuardarBorrador() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ revision, contenido }: { revision: number; contenido: ContenidoBorrador }) => {
      const { data, response } = await api.PUT("/liga/borradores/{clave}", {
        params: { path: { clave: CLAVE_NUEVA } },
        body: { revision, contenido: contenido as never },
      });
      if (!data) throw new ErrorApi(response.status);
      return data.revision;
    },
    onSuccess: () => cliente.invalidateQueries({ queryKey: ["liga", "borrador", CLAVE_NUEVA] }),
  });
}

/** Lo que el servidor necesita para calcular la cartera de una receta (sin pregunta propia). */
function cuerpoPrevia(receta: Receta, ticker?: string) {
  return {
    idea: receta.idea,
    reglas: receta.reglas.map((r) => ({ clave: r.clave, params: r.params })),
    excluidas: receta.excluidas,
    pesos: receta.pesos,
    n_empresas: receta.n_empresas,
    reparto: receta.reparto,
    max_por_sector: receta.max_por_sector,
    ...(ticker ? { ticker } : {}),
  };
}

/** La cartera que saldría hoy con esta receta. Se pide con la última foto; cambia cada vez que cambia la receta. */
export function usePrevia(receta: Receta | null, activa: boolean) {
  const api = useApi();
  const clave = receta ? JSON.stringify(cuerpoPrevia(receta)) : "";
  return useQuery({
    queryKey: ["liga", "crear", "previa", clave],
    enabled: activa && !!receta,
    queryFn: async () => {
      const { data, response } = await api.POST("/liga/seleccion/preview", { body: JSON.parse(clave) as never });
      if (!data) throw new ErrorApi(response.status);
      return data as unknown as PreviewSeleccion;
    },
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    gcTime: 60_000,
    meta: { persistir: false },
  });
}

/** Por qué una empresa entra o no sale con esta receta. Devuelve el texto que enseña la app. */
export function usePorQue() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({ receta, ticker }: { receta: Receta; ticker: string }) => {
      const { data, response } = await api.POST("/liga/seleccion/preview", { body: cuerpoPrevia(receta, ticker) as never });
      if (!data) throw new ErrorApi(response.status);
      const r = data as unknown as PreviewSeleccion;
      return r.explicacion ?? r.mensaje;
    },
  });
}

/** Busca empresas del universo por nombre o ticker. Con menos de un carácter, no pide nada. */
export function useBuscarUniverso(texto: string) {
  const api = useApi();
  const q = texto.trim();
  return useQuery({
    queryKey: ["liga", "universo", q],
    enabled: q.length > 0,
    queryFn: async () => {
      const { data, response } = await api.GET("/liga/universo/buscar", { params: { query: { q } } });
      if (!data) throw new ErrorApi(response.status);
      return data as EmpresaBusqueda[];
    },
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    meta: { persistir: false },
  });
}

/** Convierte una frase libre en reglas sugeridas mediante el conversor del servidor. */
export function useConvertirFrase() {
  const api = useApi();
  return useMutation({
    mutationFn: async ({ frase, estrategiaId }: { frase: string; estrategiaId?: string }) => {
      const { data, response } = await api.POST("/liga/convertir", {
        body: { frase, estrategia_id: estrategiaId ?? null },
      });
      if (!data) throw new ErrorApi(response.status);
      return data;
    },
  });
}

/** Pide una medida que no existe todavía. El servidor la guarda para revisarla; hay un tope diario. */
export function useEnviarIntencion() {
  const api = useApi();
  return useMutation({
    mutationFn: async (texto: string) => {
      const { response } = await api.POST("/liga/intenciones", { body: { texto } });
      if (!response.ok) throw new ErrorApi(response.status);
    },
  });
}
