// Centraliza la lectura del flag para que panel, ruta y pruebas dependan de un solo punto.
export function asistentesMcpHabilitado(): boolean {
  return process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED === "true";
}
