/** El código llega como texto; con `?code=a&code=b` llega como lista y no vale. */
export function codigoDeAcceso(valor: string | readonly string[] | undefined): string | null {
  return typeof valor === "string" && valor !== "" ? valor : null;
}

/** El retorno registrado en Supabase es vennett://acceso/callback, pero la pantalla vive en /callback porque el grupo (acceso) no sale en la ruta. */
export function reescribirRetorno(ruta: string): string | null {
  const sinEsquema = ruta.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/+\//, "").replace(/^\/+/, "");
  const coincidencia = sinEsquema.match(/^acceso\/callback\/?([?#][\s\S]*)?$/);
  if (!coincidencia) return null;
  return `/callback${coincidencia[1] ?? ""}`;
}
