/** Lo que `/liga/app/config` devuelve. Es público: no hace falta sesión. */
export type ConfigApp = {
  version_minima: string;
  interruptores: { avisos: boolean };
};

export class ErrorRed extends Error {}

/** Pide la configuración; cualquier fallo (red, servidor, forma inesperada) se lanza como ErrorRed. */
export async function pedirConfigApp(apiUrl: string, signal?: AbortSignal): Promise<ConfigApp> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`${apiUrl}/liga/app/config`, { signal, headers: { Accept: "application/json" } });
  } catch {
    throw new ErrorRed("sin red");
  }
  if (!respuesta.ok) throw new ErrorRed(`estado ${respuesta.status}`);
  const cuerpo: unknown = await respuesta.json();
  if (!esConfigApp(cuerpo)) throw new ErrorRed("forma inesperada");
  return cuerpo;
}

function esConfigApp(valor: unknown): valor is ConfigApp {
  if (typeof valor !== "object" || valor === null) return false;
  const c = valor as Record<string, unknown>;
  const i = c.interruptores as Record<string, unknown> | undefined;
  return typeof c.version_minima === "string" && typeof i === "object" && i !== null && typeof i.avisos === "boolean";
}
