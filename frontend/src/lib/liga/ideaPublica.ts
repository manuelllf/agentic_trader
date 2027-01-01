// Cliente público de POST /liga/aprender/portada/idea: sin sesión y sin reintentos automáticos.
import type { components } from "@vennett/liga-contrato/liga";
import type { Locale } from "@/i18n/locale";
import { API_URL } from "@/lib/apiOrigen";

export type IdeaPublicaIn = components["schemas"]["IdeaIn"];
export type IdeaPublicaOut = components["schemas"]["IdeaOut"];
export type ReglaIdeaPublica = components["schemas"]["ReglaIdeaOut"];

export const TIMEOUT_IDEA_MS = 30_000;

export type ResultadoIdeaPublica =
  | { estado: "ok"; datos: IdeaPublicaOut }
  | { estado: "sin_cupo"; motivo: "no_disponible" | "frecuencia" | "no_existe" }
  | { estado: "captcha" }
  | { estado: "error"; motivo: "red" | "tiempo" | "http"; status?: number }
  | { estado: "cancelada" };

function codigoDeDetalle(cuerpo: unknown): string | null {
  if (!cuerpo || typeof cuerpo !== "object") return null;
  const detail = (cuerpo as { detail?: unknown }).detail;
  if (!detail || typeof detail !== "object") return null;
  const codigo = (detail as { codigo?: unknown }).codigo;
  return typeof codigo === "string" ? codigo : null;
}

export async function probarIdeaPublica(
  entrada: { frase: string; turnstile: string },
  idioma: Locale,
  signal?: AbortSignal,
): Promise<ResultadoIdeaPublica> {
  const ctrl = new AbortController();
  let agotado = false;
  const abortar = () => ctrl.abort();
  if (signal?.aborted) return { estado: "cancelada" };
  signal?.addEventListener("abort", abortar, { once: true });
  const timer = setTimeout(() => {
    agotado = true;
    ctrl.abort();
  }, TIMEOUT_IDEA_MS);

  try {
    const body: IdeaPublicaIn = { frase: entrada.frase, turnstile: entrada.turnstile };
    const res = await fetch(`${API_URL}/liga/aprender/portada/idea`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Language": idioma,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: ctrl.signal,
    });

    if (res.ok) {
      const datos = (await res.json()) as IdeaPublicaOut;
      return { estado: "ok", datos };
    }
    if (res.status === 404) return { estado: "sin_cupo", motivo: "no_existe" };
    if (res.status === 429) return { estado: "sin_cupo", motivo: "frecuencia" };
    if (res.status === 403) return { estado: "captcha" };
    if (res.status === 503) {
      const cuerpo = await res.json().catch(() => null);
      if (codigoDeDetalle(cuerpo) === "idea_no_disponible") {
        return { estado: "sin_cupo", motivo: "no_disponible" };
      }
      return { estado: "error", motivo: "http", status: 503 };
    }
    return { estado: "error", motivo: "http", status: res.status };
  } catch (err) {
    if (agotado) return { estado: "error", motivo: "tiempo" };
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      return { estado: "cancelada" };
    }
    return { estado: "error", motivo: "red" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abortar);
  }
}
