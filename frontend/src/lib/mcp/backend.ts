// Lecturas del MCP personal contra el backend, siempre con el token del propio titular:
// la propiedad de los datos la decide Postgres (RLS) y `/liga/mcp`, no este servidor.
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
export const PLAZO_MS = 8_000;

export type LecturaBackend<T> = { ok: true; datos: T } | { ok: false; estado: number; detalle?: string };

/** El mensaje de un rechazo del backend (`detail`), si lo trae legible. */
async function detalleDe(r: Response): Promise<string | undefined> {
  try {
    const { detail } = (await r.json()) as { detail?: unknown };
    return typeof detail === "string" ? detail.slice(0, 400) : undefined;
  } catch {
    return undefined;
  }
}

export async function leerPropio<T>(ruta: string, token: string, consulta: Record<string, string | number | boolean | undefined> = {}): Promise<LecturaBackend<T>> {
  const url = new URL(`${API_URL}/liga/mcp${ruta}`);
  for (const [k, v] of Object.entries(consulta)) if (v !== undefined) url.searchParams.set(k, String(v));
  try {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(PLAZO_MS) });
    if (!r.ok) return { ok: false, estado: r.status, detalle: await detalleDe(r) };
    return { ok: true, datos: (await r.json()) as T };
  } catch {
    return { ok: false, estado: 503 };
  }
}

/** Escritura del MCP personal: siempre con el token del titular y solo bajo /liga/mcp. */
export async function escribirPropio<T>(ruta: string, token: string, cuerpo: unknown): Promise<LecturaBackend<T>> {
  try {
    const r = await fetch(`${API_URL}/liga/mcp${ruta}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
      cache: "no-store",
      signal: AbortSignal.timeout(PLAZO_MS),
    });
    return r.ok ? { ok: true, datos: (await r.json()) as T } : { ok: false, estado: r.status, detalle: await detalleDe(r) };
  } catch {
    return { ok: false, estado: 503 };
  }
}

/** Llamada pública al backend (sin token): catálogo y validación, que no guardan nada. */
export async function consultarPublico<T>(
  ruta: string,
  { lang, cuerpo, revalidar }: { lang: string; cuerpo?: unknown; revalidar?: number },
): Promise<LecturaBackend<T>> {
  try {
    const r = await fetch(`${API_URL}/liga${ruta}`, {
      method: cuerpo === undefined ? "GET" : "POST",
      headers: { "Accept-Language": lang, ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }) },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      ...(revalidar === undefined ? { cache: "no-store" as const } : { next: { revalidate: revalidar } }),
      signal: AbortSignal.timeout(PLAZO_MS),
    });
    return r.ok ? { ok: true, datos: (await r.json()) as T } : { ok: false, estado: r.status };
  } catch {
    return { ok: false, estado: 503 };
  }
}
