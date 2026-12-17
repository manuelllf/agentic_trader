import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useLocale } from "use-intl";
import createClient from "openapi-fetch";
import type { paths } from "@vennett/liga-contrato/liga";
import type { Sesiones } from "@/compartido/plataforma/puertos";

export type ClienteLiga = ReturnType<typeof createClient<paths>>;

const ApiContexto = createContext<ClienteLiga | null>(null);
const UrlWebContexto = createContext<string>("https://vennett.app");

/** Cliente tipado de la API de la liga. Añade el token de la sesión si la hay y el idioma de la app. */
export function ProveedorApi({ apiUrl, sesiones, webUrl = "https://vennett.app", children }: { apiUrl: string; sesiones: Sesiones; webUrl?: string; children: ReactNode }) {
  // El servidor traduce los textos que manda (títulos de reglas, errores) según Accept-Language.
  const idioma = useLocale() === "en" ? "en" : "es";
  const cliente = useMemo(() => {
    const api = createClient<paths>({ baseUrl: apiUrl });
    api.use({
      async onRequest({ request }) {
        const sesion = await sesiones.obtener();
        if (sesion) request.headers.set("Authorization", `Bearer ${sesion.access_token}`);
        request.headers.set("Accept-Language", idioma);
        return request;
      },
    });
    return api;
  }, [apiUrl, sesiones, idioma]);
  return (
    <ApiContexto.Provider value={cliente}>
      <UrlWebContexto.Provider value={webUrl.replace(/\/+$/, "")}>{children}</UrlWebContexto.Provider>
    </ApiContexto.Provider>
  );
}

/** Dirección pública de la web de Vennett, configurada al compilar la app. */
export function useUrlWeb(): string {
  return useContext(UrlWebContexto);
}

export function useApi(): ClienteLiga {
  const api = useContext(ApiContexto);
  if (!api) throw new Error("useApi fuera de ProveedorApi");
  return api;
}

/** Error de la API con el código HTTP, para decidir si se reintenta o se pide entrar. */
export class ErrorApi extends Error {
  constructor(readonly estado: number) {
    super(`estado ${estado}`);
  }
}

/** Si el servidor dice por qué falla (código no válido, límite de cambios…), ese texto; si no, el código HTTP. */
export function errorDeApi(estado: number, error: unknown): Error {
  const detalle = error && typeof error === "object" && "detail" in error ? (error as { detail: unknown }).detail : undefined;
  return typeof detalle === "string" ? new Error(detalle) : new ErrorApi(estado);
}
