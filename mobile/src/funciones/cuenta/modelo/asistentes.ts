import { fecha, type Locale } from "@vennett/liga-dominio";
import type { AsistenteConectado } from "@/compartido/plataforma/puertos";

export const ORDEN_PROVEEDORES = ["claude", "openai", "mistralai", "perplexity"] as const;
export type ProveedorId = (typeof ORDEN_PROVEEDORES)[number];

export const CLAUDE_CLIENT_ID = "dcb0bc49-b1b6-4b63-ab83-04b8163d3045";

export interface ProveedorMcp {
  id: ProveedorId;
  nombre: string;
  web: string;
  url: string;
  clientId?: string;
  dispKey: string;
  pasosKeys: readonly [string, string, string, string];
  notaKey: string;
}

export const PROVEEDORES: Record<ProveedorId, ProveedorMcp> = {
  claude: {
    id: "claude",
    nombre: "Claude",
    web: "claude.ai",
    url: "https://claude.ai",
    clientId: CLAUDE_CLIENT_ID,
    dispKey: "app_cuenta_asistentes_claude_disp",
    pasosKeys: [
      "app_cuenta_asistentes_claude_p1",
      "app_cuenta_asistentes_claude_p2",
      "app_cuenta_asistentes_claude_p3",
      "app_cuenta_asistentes_claude_p4",
    ],
    notaKey: "app_cuenta_asistentes_claude_nota",
  },
  openai: {
    id: "openai",
    nombre: "ChatGPT",
    web: "chatgpt.com",
    url: "https://chatgpt.com",
    dispKey: "app_cuenta_asistentes_openai_disp",
    pasosKeys: [
      "app_cuenta_asistentes_openai_p1",
      "app_cuenta_asistentes_openai_p2",
      "app_cuenta_asistentes_openai_p3",
      "app_cuenta_asistentes_openai_p4",
    ],
    notaKey: "app_cuenta_asistentes_openai_nota",
  },
  mistralai: {
    id: "mistralai",
    nombre: "Mistral Vibe",
    web: "chat.mistral.ai",
    url: "https://chat.mistral.ai",
    dispKey: "app_cuenta_asistentes_mistralai_disp",
    pasosKeys: [
      "app_cuenta_asistentes_mistralai_p1",
      "app_cuenta_asistentes_mistralai_p2",
      "app_cuenta_asistentes_mistralai_p3",
      "app_cuenta_asistentes_mistralai_p4",
    ],
    notaKey: "app_cuenta_asistentes_mistralai_nota",
  },
  perplexity: {
    id: "perplexity",
    nombre: "Perplexity",
    web: "perplexity.ai",
    url: "https://perplexity.ai",
    dispKey: "app_cuenta_asistentes_perplexity_disp",
    pasosKeys: [
      "app_cuenta_asistentes_perplexity_p1",
      "app_cuenta_asistentes_perplexity_p2",
      "app_cuenta_asistentes_perplexity_p3",
      "app_cuenta_asistentes_perplexity_p4",
    ],
    notaKey: "app_cuenta_asistentes_perplexity_nota",
  },
};

/** Mapea el nombre del cliente OAuth al proveedor conocido; los demás no tienen marca. */
export function proveedorPorNombre(nombre: string | null | undefined): ProveedorId | null {
  const normalizado = nombre?.trim().toLowerCase() ?? "";
  if (!normalizado) return null;
  if (normalizado.includes("claude") || normalizado.includes("anthropic")) return "claude";
  if (normalizado.includes("chatgpt") || normalizado.includes("openai")) return "openai";
  if (normalizado.includes("mistral")) return "mistralai";
  if (normalizado.includes("perplexity")) return "perplexity";
  return null;
}

/** Un id de ruta solo vale si es uno de los cuatro proveedores. */
export function proveedorPorId(valor: string | undefined): ProveedorId | null {
  return valor !== undefined && (ORDEN_PROVEEDORES as readonly string[]).includes(valor)
    ? (valor as ProveedorId)
    : null;
}

/** Proveedores aún sin conectar, en el orden de la web. */
export function proveedoresLibres(conectados: readonly (ProveedorId | null)[]): ProveedorId[] {
  const ocupados = new Set(conectados.filter((id): id is ProveedorId => id !== null));
  return ORDEN_PROVEEDORES.filter((id) => !ocupados.has(id));
}

/** Nombre visible de un asistente: el suyo o el de reserva que pase la pantalla. */
export function nombreAsistente(asistente: AsistenteConectado, respaldo: string): string {
  return asistente.nombre?.trim() || respaldo;
}

/** Fecha de conexión en el idioma de la app, o null si no se puede leer. */
export function fechaConectado(iso: string | undefined, idioma: Locale): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return fecha(d, undefined, idioma);
}

/** Dirección del servidor MCP personal sobre la web configurada de la app. */
export function urlMcp(webUrl: string): string {
  return `${webUrl.replace(/\/+$/, "")}/api/mcp/me`;
}

/** Página pública del servidor MCP en el idioma de la app. */
export function urlPaginaMcp(webUrl: string, idioma: Locale): string {
  const base = webUrl.replace(/\/+$/, "");
  return `${base}${idioma === "en" ? "/en" : ""}/mcp`;
}

/** Dirección de metadatos del recurso: su 200 enciende el bloque de Cuenta. */
export function urlRecurso(webUrl: string): string {
  return `${webUrl.replace(/\/+$/, "")}/api/mcp/recurso`;
}

/** «Claude y Mistral Vibe» en el idioma dado, como el resumen de la web. */
export function unirNombres(nombres: readonly string[], locale: string): string {
  if (nombres.length <= 1) return nombres[0] ?? "";
  if (typeof Intl !== "undefined" && "ListFormat" in Intl) {
    return new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format([...nombres]);
  }
  return nombres.join(", ");
}

/** Permisos de borradores por cliente, tal como salen de /liga/mcp-permisos. */
export function mapaPermisos(permisos: readonly { client_id: string; borradores: boolean }[]): Record<string, boolean> {
  const mapa: Record<string, boolean> = {};
  for (const item of permisos) mapa[item.client_id] = Boolean(item.borradores);
  return mapa;
}


/** Confirmados en aal2 por cliente, tal como salen de /liga/mcp-permisos. */
export function mapaConfirmados(
  permisos: readonly { client_id: string; confirmado_aal2_en?: string | null }[],
): Record<string, boolean> {
  const mapa: Record<string, boolean> = {};
  for (const item of permisos) mapa[item.client_id] = Boolean(item.confirmado_aal2_en);
  return mapa;
}
