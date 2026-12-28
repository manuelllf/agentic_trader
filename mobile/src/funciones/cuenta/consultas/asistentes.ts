import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorDeApi, useApi, useUrlWeb } from "@/compartido/api/Api";
import type { AsistenteConectado } from "@/compartido/plataforma/puertos";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { mapaConfirmados, mapaPermisos, urlRecurso } from "../modelo/asistentes";

export type DatosAsistentes = {
  asistentes: AsistenteConectado[];
  permisos: Record<string, boolean>;
  confirmados: Record<string, boolean>;
};

const CLAVE_ASISTENTES = ["cuenta", "asistentes"] as const;
const CLAVE_CONECTADOS = ["cuenta", "asistentes-conectados"] as const;
const CLAVE_RECURSO = ["cuenta", "mcp-recurso"] as const;

/** El bloque solo se ve si la web configurada responde 200 en el recurso MCP; ante cualquier fallo, oculto. */
export function useRecursoMcp() {
  const webUrl = useUrlWeb();
  return useQuery({
    queryKey: [...CLAVE_RECURSO, webUrl],
    queryFn: async (): Promise<boolean> => {
      try {
        const respuesta = await fetch(urlRecurso(webUrl), { headers: { Accept: "application/json" } });
        return respuesta.status === 200;
      } catch {
        return false;
      }
    },
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/** Solo la lista de conectados, para el resumen de Cuenta. Silenciosa si falla: el detalle ya avisa. */
export function useAsistentesConectados(activa: boolean) {
  const sesiones = useSesiones();
  return useQuery({
    queryKey: CLAVE_CONECTADOS,
    enabled: activa,
    queryFn: () => sesiones.asistentesConectados(),
    retry: false,
    staleTime: 60_000,
  });
}

/** Conectados más el permiso de borradores de cada uno; si los permisos fallan, se sigue sin ellos. */
export function useAsistentes(activa: boolean) {
  const api = useApi();
  const sesiones = useSesiones();
  const cliente = useQueryClient();
  return useQuery<DatosAsistentes>({
    queryKey: CLAVE_ASISTENTES,
    enabled: activa,
    queryFn: async () => {
      // Reutiliza los conectados ya pedidos por el bloque de Cuenta: una sola lista de grants.
      const conectados = cliente.fetchQuery({
        queryKey: CLAVE_CONECTADOS,
        queryFn: () => sesiones.asistentesConectados(),
        staleTime: 60_000,
      });
      const [asistentes, permisosRes] = await Promise.all([
        conectados,
        api.GET("/liga/mcp-permisos").then((r) => (r.data ? r.data : null)).catch(() => null),
      ]);
      return {
        asistentes,
        permisos: permisosRes ? mapaPermisos(permisosRes) : {},
        confirmados: permisosRes ? mapaConfirmados(permisosRes) : {},
      };
    },
    retry: false,
    staleTime: 60_000,
  });
}

/** Guarda si un asistente puede crear borradores, con cambio optimista y vuelta atrás si falla. */
export function useGuardarPermisoMcp() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async ({ clientId, borradores }: { clientId: string; borradores: boolean }) => {
      const { data, error, response } = await api.PUT("/liga/mcp-permisos/{client_id}", {
        params: { path: { client_id: clientId } },
        body: { borradores },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onMutate: async ({ clientId, borradores }) => {
      await cliente.cancelQueries({ queryKey: CLAVE_ASISTENTES });
      const anterior = cliente.getQueryData<DatosAsistentes>(CLAVE_ASISTENTES);
      if (anterior) {
        cliente.setQueryData<DatosAsistentes>(CLAVE_ASISTENTES, {
          ...anterior,
          permisos: { ...anterior.permisos, [clientId]: borradores },
        });
      }
      return { anterior };
    },
    onError: (_error, _variables, contexto) => {
      if (contexto?.anterior) cliente.setQueryData(CLAVE_ASISTENTES, contexto.anterior);
    },
    onSuccess: (data, { clientId }) => {
      cliente.setQueryData<DatosAsistentes>(CLAVE_ASISTENTES, (prev) =>
        prev ? { ...prev, permisos: { ...prev.permisos, [clientId]: data.borradores } } : prev,
      );
    },
  });
}

/** Reconfirma un asistente ya conectado poniendo la marca aal2 (desde el detalle, con la
 * sesión ya en aal2). Sin factor no hace falta: la puerta no lo exige. */
export function useConfirmarPermisoMcp() {
  const api = useApi();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (clientId: string) => {
      const { data, error, response } = await api.POST("/liga/mcp-permisos/{client_id}/confirmar", {
        params: { path: { client_id: clientId } },
      });
      if (!data) throw errorDeApi(response.status, error);
      return data;
    },
    onSuccess: (data, clientId) => {
      cliente.setQueryData<DatosAsistentes>(CLAVE_ASISTENTES, (prev) =>
        prev
          ? { ...prev, confirmados: { ...prev.confirmados, [clientId]: Boolean(data.confirmado_aal2_en) } }
          : prev,
      );
    },
  });
}

// La limpieza del permiso no puede bloquear la desconexión, como en la web: dos intentos y se sigue.
async function borrarPermisoBestEffort(
  api: ReturnType<typeof useApi>,
  clientId: string,
): Promise<void> {
  for (let intento = 0; intento < 2; intento++) {
    try {
      const { response } = await api.DELETE("/liga/mcp-permisos/{client_id}", {
        params: { path: { client_id: clientId } },
      });
      if (response.ok) return;
    } catch {
      // Sin permiso leído no pasa nada: la revocación de Supabase ya corta el acceso nuevo.
    }
  }
}

/** Desconecta revocar en Supabase y limpia el permiso de borradores sin bloquear. */
export function useDesconectarAsistente() {
  const api = useApi();
  const sesiones = useSesiones();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: async (clientId: string) => {
      await sesiones.desconectarAsistente(clientId);
      await borrarPermisoBestEffort(api, clientId);
    },
    onSuccess: () => {
      void cliente.invalidateQueries({ queryKey: CLAVE_ASISTENTES });
      void cliente.invalidateQueries({ queryKey: CLAVE_CONECTADOS });
    },
  });
}
