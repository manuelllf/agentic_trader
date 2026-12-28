// @vitest-environment jsdom
import { act, createElement, Fragment, StrictMode, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import es from "@vennett/textos/messages/es/auth.json";

const mocks = vi.hoisted(() => ({
  cliente: undefined as
    | {
        auth: {
          getSession: ReturnType<typeof vi.fn>;
          mfa: { getAuthenticatorAssuranceLevel: ReturnType<typeof vi.fn> };
          oauth: {
            getAuthorizationDetails: ReturnType<typeof vi.fn>;
            approveAuthorization: ReturnType<typeof vi.fn>;
            denyAuthorization: ReturnType<typeof vi.fn>;
          };
        };
      }
    | null
    | undefined,
  getSession: vi.fn(),
  getAuthenticatorAssuranceLevel: vi.fn(),
  getAuthorizationDetails: vi.fn(),
  approveAuthorization: vi.fn(),
  denyAuthorization: vi.fn(),
  guardarPermisoMcp: vi.fn(),
  yoAal2: true,
}));

vi.mock("../../_sesion/SesionContext", () => ({
  useSesion: () => ({ estado: "dentro", yo: { aal2: mocks.yoAal2 } }),
}));
vi.mock("@/lib/liga/api", () => ({
  guardarPermisoMcp: (...args: unknown[]) => mocks.guardarPermisoMcp(...args),
}));

vi.mock("@/lib/liga/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/liga/supabase")>()),
  useSupabase: () => mocks.cliente,
}));
vi.mock("@/i18n/Provider", () => ({
  useLanguage: () => ({ locale: "es", changing: false, selectLocale: () => {} }),
}));
vi.mock("@/components/AvisoIdioma", () => ({ AvisoIdioma: () => null }));
vi.mock("next/link", () => ({
  default: (props: ComponentProps<"a">) => createElement("a", props),
}));
vi.mock("next-intl", () => {
  const dict = es as Record<string, string>;
  const format = (key: string, values?: Record<string, string>) => {
    let text = dict[key] ?? key;
    if (values) {
      for (const [k, v] of Object.entries(values)) text = text.replace(`{${k}}`, v);
    }
    return text;
  };
  const t = Object.assign(format, {
    rich: (key: string, tags: Record<string, (chunks: ReactNode) => ReactNode>) => {
      const raw = dict[key] ?? key;
      const match = raw.match(/^(.*)<(\w+)>(.*)<\/\2>(.*)$/);
      if (!match) return raw;
      const [, before, tag, inner, after] = match;
      return createElement(Fragment, null, before, tags[tag]?.(inner) ?? inner, after);
    },
  });
  return { useTranslations: () => t, useLocale: () => "es" };
});

import OAuthConsentPage from "./page";
import { debePedirCodigo, hostDeRedireccion, rutaLoginConRetorno, urlRedireccionSegura } from "./consent";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DETALLES = {
  authorization_id: "auth-123",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  client: {
    id: "client-1",
    name: "Claude",
    uri: "https://claude.ai",
    logo_uri: "",
  },
  user: {
    id: "user-1",
    email: "persona@example.com",
  },
  scope: "openid",
};

let navegacion: { search: string; pathname: string; assign: ReturnType<typeof vi.fn>; replace: ReturnType<typeof vi.fn> };
let root: Root | undefined;
let host: HTMLDivElement | undefined;

async function montar(search = "?authorization_id=auth-123") {
  navegacion = { search, pathname: "/oauth/consent", assign: vi.fn(), replace: vi.fn() };
  vi.stubGlobal("location", navegacion);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(createElement(StrictMode, null, createElement(OAuthConsentPage))));
  return host;
}

const botonPorTexto = (el: HTMLElement, texto: string) =>
  [...el.querySelectorAll<HTMLButtonElement>(".acc-formulario button")].find((b) => b.textContent === texto);

beforeEach(() => {
  mocks.yoAal2 = true;
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: "tok" } }, error: null });
  mocks.getAuthenticatorAssuranceLevel.mockResolvedValue({
    data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null,
  });
  mocks.getAuthorizationDetails.mockResolvedValue({ data: DETALLES, error: null });
  mocks.approveAuthorization.mockResolvedValue({
    data: { redirect_url: "https://claude.ai/api/mcp/auth_callback?code=ok&state=xyz" },
    error: null,
  });
  mocks.denyAuthorization.mockResolvedValue({
    data: { redirect_url: "https://claude.ai/api/mcp/auth_callback?error=access_denied" },
    error: null,
  });
  mocks.guardarPermisoMcp.mockResolvedValue({
    client_id: "client-1",
    borradores: true,
    actualizado_en: "2026-12-15T20:00:00Z",
  });
  mocks.cliente = {
    auth: {
      getSession: mocks.getSession,
      mfa: { getAuthenticatorAssuranceLevel: mocks.getAuthenticatorAssuranceLevel },
      oauth: {
        getAuthorizationDetails: mocks.getAuthorizationDetails,
        approveAuthorization: mocks.approveAuthorization,
        denyAuthorization: mocks.denyAuthorization,
      },
    },
  };
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("marca oficial en el consentimiento", () => {
  const marca = async (redirect_uri: string) => {
    mocks.getAuthorizationDetails.mockResolvedValue({ data: { ...DETALLES, redirect_uri }, error: null });
    const el = await montar();
    return el.querySelector(".oauth-uni-marca")?.getAttribute("data-proveedor");
  };

  it("sale cuando el acceso vuelve al dominio del proveedor", async () => {
    expect(await marca("https://claude.ai/api/mcp/auth_callback")).toBe("claude");
  });

  it.each([
    "https://claude.ai.example.com/callback",
    "https://example.com/callback",
    "http://localhost:3118/callback",
  ])("un cliente que solo se llama Claude no la recibe: %s", async (uri) => {
    expect(await marca(uri)).toBe("otro");
  });
});

describe("oauth consent helpers", () => {
  it("accepts https and local http redirect URLs only", () => {
    expect(urlRedireccionSegura("https://claude.ai/cb?code=1")).toBe("https://claude.ai/cb?code=1");
    expect(urlRedireccionSegura("http://localhost:3000/cb")).toBe("http://localhost:3000/cb");
    expect(urlRedireccionSegura("http://127.0.0.1:8080/cb")).toBe("http://127.0.0.1:8080/cb");
    expect(urlRedireccionSegura("http://[::1]:8080/cb")).toBe("http://[::1]:8080/cb");

    expect(urlRedireccionSegura("http://evil.example/cb")).toBeNull();
    expect(urlRedireccionSegura("http://localhost.evil.example/cb")).toBeNull();
    expect(urlRedireccionSegura("javascript:alert(1)")).toBeNull();
    expect(urlRedireccionSegura("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(urlRedireccionSegura("https://user:pass@claude.ai/cb")).toBeNull();
    expect(urlRedireccionSegura("/relative")).toBeNull();
    expect(urlRedireccionSegura("")).toBeNull();
  });

  it("extracts redirect host and builds a validated login return path", () => {
    expect(hostDeRedireccion("https://claude.ai/api/mcp/auth_callback")).toBe("claude.ai");
    expect(hostDeRedireccion("http://localhost:6274/callback")).toBe("localhost:6274");
    expect(hostDeRedireccion("not-a-url")).toBeNull();
    expect(rutaLoginConRetorno("auth-123")).toBe(
      "/entrar?next=%2Foauth%2Fconsent%3Fauthorization_id%3Dauth-123",
    );
    expect(rutaLoginConRetorno("auth-123", "en")).toBe(
      "/en/sign-in?next=%2Foauth%2Fconsent%3Fauthorization_id%3Dauth-123",
    );
  });
});

describe("OAuthConsentPage", () => {
  it("renders a skeleton while waiting for Supabase without calling auth methods", async () => {
    mocks.cliente = undefined;
    const el = await montar();
    expect(el.querySelector('[role="status"]')?.textContent).toContain(es.auth_oauth_cargando);
    expect(el.querySelectorAll(".acc-formulario button")).toHaveLength(0);
    expect(mocks.getSession).not.toHaveBeenCalled();
  });

  it("redirects to login preserving the return path when there is no session", async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await montar("?authorization_id=auth-123");
    expect(navegacion.replace).toHaveBeenCalledWith(
      "/entrar?next=%2Foauth%2Fconsent%3Fauthorization_id%3Dauth-123",
    );
    expect(mocks.getAuthorizationDetails).not.toHaveBeenCalled();
  });

  it("redirects immediately when consent was already granted", async () => {
    mocks.getAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: "https://claude.ai/api/mcp/auth_callback?code=already" },
      error: null,
    });
    await montar();
    expect(navegacion.assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?code=already");
  });

  it("rejects an unsafe redirect_url on already-consented responses", async () => {
    mocks.getAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: "javascript:alert(1)" },
      error: null,
    });
    const el = await montar();
    expect(navegacion.assign).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(es.auth_oauth_error_redireccion);
  });

  it("displays client details, united logos, square drafts checkbox, host, privacy link and Allow/Cancel buttons", async () => {
    const el = await montar();
    expect(el.textContent).toContain("Claude");
    expect(el.textContent).toContain("claude.ai");
    expect(el.textContent).toContain(es.auth_oauth_comparte_datos);
    expect(el.textContent).toContain(es.auth_oauth_solo_lectura);
    expect(el.textContent).toContain(es.auth_oauth_no_comparte_datos);
    expect(el.textContent).toContain(es.auth_oauth_aviso_proveedor);
    expect(el.textContent).toContain("sí puede consultar tu correo");
    expect(el.textContent).not.toContain("Nunca tu correo");
    expect(el.textContent).not.toContain("no puede crear, cambiar ni borrar nada");
    expect(el.querySelector(".oauth-uni")).not.toBeNull();
    expect(el.querySelector(".oauth-uni-enlace")).not.toBeNull();
    expect(el.querySelector('[data-proveedor="claude"]')).not.toBeNull();
    expect(el.querySelector(".oauth-casilla-box")).not.toBeNull();
    const privacyLink = [...el.querySelectorAll(".acc-formulario a")].find(
      (a) => a.getAttribute("href") === "/legal/privacidad",
    );
    expect(privacyLink).toBeDefined();
    expect(botonPorTexto(el, es.auth_oauth_permitir)).toBeDefined();
    expect(botonPorTexto(el, es.auth_oauth_cancelar)).toBeDefined();
  });

  it("renders a neutral mark for unknown OAuth clients", async () => {
    mocks.getAuthorizationDetails.mockResolvedValueOnce({
      data: { ...DETALLES, redirect_uri: "https://example.com/callback",
        client: { ...DETALLES.client, name: "Cliente propio" } },
      error: null,
    });
    const el = await montar();
    expect(el.querySelector('[data-proveedor="otro"]')).not.toBeNull();
  });

  it("approves authorization and redirects to the returned redirect_url", async () => {
    const el = await montar();
    const casilla = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(casilla).not.toBeNull();
    expect(casilla.checked).toBe(false);
    expect(el.textContent).toContain(es.auth_oauth_borradores_label);
    expect(el.textContent).toContain(es.auth_oauth_borradores_ayuda);
    await act(async () => botonPorTexto(el, es.auth_oauth_permitir)!.click());
    // Aprobar siempre registra el permiso (borradores en false si no se marcó): sin la fila
    // no hay marca aal2 que la puerta pueda comprobar para el token del asistente.
    expect(mocks.guardarPermisoMcp).toHaveBeenCalledWith("client-1", false);
    expect(mocks.approveAuthorization).toHaveBeenCalledWith("auth-123", { skipBrowserRedirect: true });
    expect(navegacion.assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?code=ok&state=xyz");
  });

  it("saves drafts permission before approving when checkbox is checked", async () => {
    const orden: string[] = [];
    mocks.guardarPermisoMcp.mockImplementation(async () => {
      orden.push("put");
      return { client_id: "client-1", borradores: true, actualizado_en: "2026-12-15T20:00:00Z" };
    });
    mocks.approveAuthorization.mockImplementation(async () => {
      orden.push("approve");
      return { data: { redirect_url: "https://claude.ai/api/mcp/auth_callback?code=ok" }, error: null };
    });

    const el = await montar();
    const casilla = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => casilla.click());
    expect(casilla.checked).toBe(true);
    await act(async () => botonPorTexto(el, es.auth_oauth_permitir)!.click());

    expect(mocks.guardarPermisoMcp).toHaveBeenCalledWith("client-1", true);
    expect(mocks.approveAuthorization).toHaveBeenCalledWith("auth-123", { skipBrowserRedirect: true });
    expect(orden).toEqual(["put", "approve"]);
    expect(navegacion.assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?code=ok");
  });

  it("without aal2 a failed permission save does not block approval (no mark to set)", async () => {
    mocks.yoAal2 = false;
    mocks.guardarPermisoMcp.mockResolvedValue("Sin conexion");
    const el = await montar();
    const casilla = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => casilla.click());
    await act(async () => botonPorTexto(el, es.auth_oauth_permitir)!.click());
    expect(mocks.guardarPermisoMcp).toHaveBeenCalledWith("client-1", true);
    expect(mocks.approveAuthorization).toHaveBeenCalledWith("auth-123", { skipBrowserRedirect: true });
    expect(navegacion.assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?code=ok&state=xyz");
  });

  it("blocks approval and shows inline error if saving drafts permission fails", async () => {
    mocks.guardarPermisoMcp.mockResolvedValue("Sin conexion");
    const el = await montar();
    const casilla = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => casilla.click());
    await act(async () => botonPorTexto(el, es.auth_oauth_permitir)!.click());

    expect(mocks.guardarPermisoMcp).toHaveBeenCalledWith("client-1", true);
    expect(mocks.approveAuthorization).not.toHaveBeenCalled();
    expect(navegacion.assign).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(es.auth_oauth_error_accion);
    expect(botonPorTexto(el, es.auth_oauth_permitir)?.disabled).toBe(false);
  });

  it("denies authorization without saving permission even if checkbox is checked", async () => {
    const el = await montar();
    const casilla = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    await act(async () => casilla.click());
    await act(async () => botonPorTexto(el, es.auth_oauth_cancelar)!.click());
    expect(mocks.guardarPermisoMcp).not.toHaveBeenCalled();
    expect(mocks.denyAuthorization).toHaveBeenCalledWith("auth-123", { skipBrowserRedirect: true });
    expect(navegacion.assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?error=access_denied");
  });

  it("prevents double-click submissions while an action is in flight", async () => {
    let resolver!: (val: unknown) => void;
    mocks.approveAuthorization.mockReturnValue(new Promise((resolve) => { resolver = resolve; }));
    const el = await montar();
    const permitir = botonPorTexto(el, es.auth_oauth_permitir)!;
    await act(async () => {
      permitir.click();
      permitir.click();
    });
    expect(mocks.approveAuthorization).toHaveBeenCalledTimes(1);
    expect(permitir.disabled).toBe(true);
    expect(botonPorTexto(el, es.auth_oauth_cancelar)?.disabled).toBe(true);
    await act(async () => resolver({ data: { redirect_url: "https://claude.ai/cb?code=1" }, error: null }));
    expect(navegacion.assign).toHaveBeenCalledWith("https://claude.ai/cb?code=1");
  });

  it("shows an error state when authorization_id is missing or invalid", async () => {
    const sinId = await montar("");
    expect(sinId.querySelector('[role="alert"]')?.textContent).toBe(es.auth_oauth_error_invalido);
    expect(mocks.getAuthorizationDetails).not.toHaveBeenCalled();

    act(() => root!.unmount());
    sinId.remove();

    mocks.getAuthorizationDetails.mockResolvedValue({
      data: null,
      error: { name: "AuthApiError", status: 404, message: "not found" },
    });
    const invalido = await montar("?authorization_id=expired-1");
    expect(invalido.querySelector('[role="alert"]')?.textContent).toBe(es.auth_oauth_error_invalido);
  });

  it("shows a retryable error on network failure", async () => {
    mocks.getAuthorizationDetails.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const el = await montar();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(es.auth_oauth_error_red);
    const retry = botonPorTexto(el, es.auth_oauth_reintentar);
    expect(retry).toBeDefined();

    mocks.getAuthorizationDetails.mockResolvedValue({ data: DETALLES, error: null });
    await act(async () => retry!.click());
    expect(el.textContent).toContain("Claude");
  });

  it("rejects an unsafe redirect_url returned by approveAuthorization or denyAuthorization", async () => {
    mocks.approveAuthorization.mockResolvedValue({
      data: { redirect_url: "http://evil.example/steal?code=123" },
      error: null,
    });
    const el = await montar();
    await act(async () => botonPorTexto(el, es.auth_oauth_permitir)!.click());
    expect(navegacion.assign).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(es.auth_oauth_error_redireccion);
  });
});

describe("consentimiento con segundo paso pendiente (E4)", () => {
  it("debePedirCodigo solo cuando el siguiente nivel es aal2 y el actual no", () => {
    expect(debePedirCodigo("aal1", "aal2")).toBe(true);
    expect(debePedirCodigo("aal2", "aal2")).toBe(false);
    expect(debePedirCodigo("aal1", "aal1")).toBe(false);
    expect(debePedirCodigo(null, "aal2")).toBe(true);
    expect(debePedirCodigo("aal1", null)).toBe(false);
  });

  it("con sesión aal1 y factor pendiente vuelve a entrar conservando el retorno, sin pedir detalles", async () => {
    mocks.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null,
    });
    await montar();
    expect(navegacion.replace).toHaveBeenCalledWith(rutaLoginConRetorno("auth-123", "es"));
    expect(mocks.getAuthorizationDetails).not.toHaveBeenCalled();
  });
});
