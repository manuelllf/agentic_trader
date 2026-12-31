import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ErrorApi, useApi, type ClienteLiga } from "@/compartido/api/Api";

type Resultado<R> = { data?: R; response: Response };

/** Cambia una estrategia en el servidor y refresca Mías, la ventana de cambios y el borrador de Crear. */
function useMutacionEstrategia<T, R = void>(ejecutar: (api: ClienteLiga, arg: T) => Promise<Resultado<R>>) {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (arg: T) => {
      const { data, response } = await ejecutar(api, arg);
      if (!response.ok) throw new ErrorApi(response.status);
      return data as R;
    },
    onSuccess: (_data, arg) => {
      const id = typeof arg === "string"
        ? arg
        : arg && typeof arg === "object" && "id" in arg && typeof arg.id === "string"
          ? arg.id
          : null;
      void cliente.invalidateQueries({ queryKey: ["liga", "estrategias"] });
      void cliente.invalidateQueries({ queryKey: ["liga", "ventana"] });
      // Al editar, apuntar o cambiar empresas dentro de la ventana se rehace la cartera y el estado.
      void cliente.invalidateQueries({ queryKey: id ? ["liga", "ficha", id] : ["liga", "ficha"] });
      void cliente.invalidateQueries({ queryKey: ["liga", "portada"] });
      void cliente.invalidateQueries({ queryKey: ["liga", "yo", "widget"] });
    },
  });
}

/** Apunta una estrategia a la próxima jornada (pantalla 24). */
export function useApuntar() {
  return useMutacionEstrategia((api, id: string) =>
    api.POST("/liga/estrategias/{id}/apuntar", { params: { path: { id } } }));
}

/** Quita una estrategia de la jornada (pantalla 22: menú de fila). */
export function useDesapuntar() {
  return useMutacionEstrategia((api, id: string) =>
    api.POST("/liga/estrategias/{id}/desapuntar", { params: { path: { id } } }));
}

/** Decide qué pasa con la cartera cada mes: revisarla o mantenerla. */
export function useCadaDia1() {
  return useMutacionEstrategia((api, { id, opcion }: { id: string; opcion: "revisar" | "mantener" }) =>
    api.POST("/liga/estrategias/{id}/cada-dia-1", { params: { path: { id } }, body: { opcion } }));
}

/** Borra una estrategia que no está jugando. */
export function useBorrarEstrategia() {
  return useMutacionEstrategia((api, id: string) =>
    api.DELETE("/liga/estrategias/{id}", { params: { path: { id } } }));
}

/** Quita una empresa de la cartera en la ventana de cambios (pantalla 21). */
export function useExcluirEmpresa() {
  return useMutacionEstrategia((api, { id, ticker }: { id: string; ticker: string }) =>
    api.POST("/liga/estrategias/{id}/exclusiones/{ticker}", { params: { path: { id, ticker } } }));
}

/** Devuelve una empresa quitada a la cartera en la ventana de cambios. */
export function useRecuperarEmpresa() {
  return useMutacionEstrategia((api, { id, ticker }: { id: string; ticker: string }) =>
    api.DELETE("/liga/estrategias/{id}/exclusiones/{ticker}", { params: { path: { id, ticker } } }));
}

/** Deshace los cambios de la ventana: la cartera vuelve a como salió de la formación. */
export function useVolverFormacion() {
  return useMutacionEstrategia((api, id: string) =>
    api.POST("/liga/estrategias/{id}/formacion/volver", { params: { path: { id } } }));
}

export type CambiosEstrategia = {
  nombre?: string;
  iniciales?: string | null;
  forma?: "circulo" | "escudo" | "hexagono";
  dibujo?: "liso" | "mitades" | "diagonal" | "franja";
  color1?: string;
  color2?: string;
  visibilidad?: "privada" | "publicada";
};

/** Cambia nombre, escudo y visibilidad de una estrategia (pantalla 23). Entra en la próxima jornada. */
export function useEditarEstrategia() {
  return useMutacionEstrategia((api, { id, cambios }: { id: string; cambios: CambiosEstrategia }) =>
    api.PATCH("/liga/estrategias/{id}", { params: { path: { id } }, body: cambios }));
}

/** Crea una estrategia vacía con su nombre y su escudo (Crear, paso Revisar). Devuelve su id. */
export function useCrearEstrategia() {
  return useMutacionEstrategia((api, body: { nombre: string; escudo: EscudoIn }) =>
    api.POST("/liga/estrategias", { body }));
}

/** Escudo tal como lo pide la API: el color2 siempre relleno y las iniciales en null si van vacías. */
export type EscudoIn = {
  forma: "circulo" | "escudo" | "hexagono";
  dibujo: "liso" | "mitades" | "diagonal" | "franja";
  color1: string;
  color2: string;
  iniciales: string | null;
};

/** Pasa el borrador «nueva» a la estrategia recién creada (la clave del borrador deja de existir). */
export function useVincularBorrador() {
  return useMutacionEstrategia((api, { id, revision }: { id: string; revision: number }) =>
    api.POST("/liga/borradores/nueva/vincular/{estrategia_id}", { params: { path: { estrategia_id: id }, query: { revision } } }));
}

/** Guarda la receta de la estrategia (reglas, criterios, excluidas, número de empresas). */
export function useGuardarReceta() {
  return useMutacionEstrategia((api, { id, receta }: { id: string; receta: RecetaEntrada }) =>
    api.POST("/liga/estrategias/{id}/receta", { params: { path: { id } }, body: receta }));
}

/** La receta tal como la guarda la API (sin pregunta propia: apagada en la app). */
export type RecetaEntrada = {
  idea: string | null;
  reglas: { clave: string; params: Record<string, unknown> }[];
  excluidas: string[];
  pesos: Record<string, number>;
  n_empresas: number;
  reparto: string;
  max_por_sector: number;
};

/** Cambia la visibilidad, la declaración y el «cada día 1» de una estrategia (Crear, al apuntarse). */
export function usePatchEstrategia() {
  return useMutacionEstrategia((api, { id, cambios }: { id: string; cambios: Partial<{ visibilidad: "privada" | "publicada"; declara_posiciones: "si" | "no"; cada_dia_1: "revisar" | "mantener" }> }) =>
    api.PATCH("/liga/estrategias/{id}", { params: { path: { id } }, body: cambios }));
}
