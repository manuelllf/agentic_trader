import type { Widgets } from "../plataforma/puertos";

/** Lo que el servidor manda para los widgets (GET /liga/yo/widget). */
type Respuesta = Record<string, unknown>;

/**
 * Pide la instantánea de los widgets y la guarda para que se repinten. Sin sesión, deja los widgets
 * en «sin sesión». Si no hay red, no toca lo último que se guardó.
 */
export async function refrescarWidgets(
  { apiUrl, token, widgets }: { apiUrl: string; token: string | null; widgets: Widgets },
  pedir: typeof fetch = fetch,
): Promise<void> {
  if (!token) {
    widgets.guardar(JSON.stringify({ sesion: false, estrategias: [], ventana: { abierta: false, cierra_en: null }, sp_semana: null, dato_del: null }));
    return;
  }
  try {
    const respuesta = await pedir(`${apiUrl}/liga/yo/widget`, { headers: { Authorization: `Bearer ${token}` } });
    if (respuesta.status === 401) {
      widgets.guardar(JSON.stringify({ sesion: false, estrategias: [], ventana: { abierta: false, cierra_en: null }, sp_semana: null, dato_del: null }));
      return;
    }
    if (!respuesta.ok) return;
    const datos = (await respuesta.json()) as Respuesta;
    widgets.guardar(JSON.stringify({ ...datos, sesion: true }));
  } catch {
    // Sin red: los widgets siguen con lo último que se guardó.
  }
}
