// Contrato común de las herramientas MCP de Vennett. Cada herramienta vive en su módulo y se
// registra aquí con el mismo adaptador: añadir una no obliga a tocar el servidor ni el protocolo.
import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";

export const SOLO_LECTURA = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** Única escritura permitida: crea un borrador privado nuevo, sin tocar nada que ya exista. */
export const ESCRITURA_BORRADOR = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

export type Anotaciones = typeof SOLO_LECTURA | typeof ESCRITURA_BORRADOR;

export type Resultado = {
  datos: Record<string, unknown>;
  /** Error de la herramienta (dato que falta, recurso inexistente), no del protocolo. */
  error?: boolean;
};

export type DefinicionHerramienta<Esquema extends z.ZodObject = z.ZodObject, Contexto = void> = {
  nombre: string;
  titulo: string;
  descripcion: string;
  /** `z.strictObject`: un argumento que no existe es un error, no se ignora. */
  esquema: Esquema;
  /** Solo lectura salvo que la herramienta diga otra cosa. */
  anotaciones?: Anotaciones;
  ejecutar: (args: z.output<Esquema>, contexto: Contexto) => Promise<Resultado>;
};

const MENSAJE_FALLO = "The data source is temporarily unavailable. Try again in a few minutes.";

/** Una herramienta cualquiera; sirve para listar definiciones con esquemas distintos. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type HerramientaAny<Contexto = void> = DefinicionHerramienta<any, Contexto>;

export function respuesta({ datos, error }: Resultado) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(datos, null, 2) }],
    structuredContent: datos,
    isError: error === true,
  };
}

/**
 * Registra las herramientas en el servidor. `resolverContexto` obtiene lo que cada herramienta
 * necesita de la petición (en el MCP personal, el titular autenticado); en el público no hay nada.
 */
export function registrarHerramientas<Contexto = void>(
  server: McpServer,
  herramientas: HerramientaAny<Contexto>[],
  resolverContexto: (ctx: ServerContext) => Contexto,
): void {
  for (const h of herramientas) {
    server.registerTool(
      h.nombre,
      // El título va en los dos sitios: hay clientes que solo leen el de las anotaciones.
      { title: h.titulo, description: h.descripcion, inputSchema: h.esquema, annotations: { title: h.titulo, ...(h.anotaciones ?? SOLO_LECTURA) } },
      async (args: unknown, ctx: ServerContext) => {
        try {
          return respuesta(await h.ejecutar(args as never, resolverContexto(ctx)));
        } catch {
          return respuesta({ datos: { error: MENSAJE_FALLO }, error: true });
        }
      },
    );
  }
}
