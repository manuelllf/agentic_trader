// @vitest-environment jsdom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OAuthGrant } from "@supabase/supabase-js";
import { reiniciarCapasParaTest } from "@/lib/liga/capas";

const estado = vi.hoisted(() => ({
  habilitado: true,
  locale: "es" as "es" | "en",
  sb: null as unknown,
  listGrants: vi.fn(),
  revokeGrant: vi.fn(),
  getPermisosMcp: vi.fn(),
  guardarPermisoMcp: vi.fn(),
  borrarPermisoMcp: vi.fn(),
  getYo: vi.fn(),
  confirmarPermisoMcp: vi.fn(),
  clipboardWrite: vi.fn(),
  windowOpen: vi.fn(),
  yo: null as { aal2: boolean } | null,
}));

vi.mock("next-intl", async (importOriginal) => {
  const cuentaEs = (await import("@vennett/textos/messages/es/account.json")).default;
  const appCuentaEs = (await import("@vennett/textos/messages/es/appCuenta.json")).default;
  const authEs = (await import("@vennett/textos/messages/es/auth.json")).default;
  const comunEs = (await import("@vennett/textos/messages/es/common.json")).default;
  const cuentaEn = (await import("@vennett/textos/messages/en/account.json")).default;
  const appCuentaEn = (await import("@vennett/textos/messages/en/appCuenta.json")).default;
  const authEn = (await import("@vennett/textos/messages/en/auth.json")).default;
  const comunEn = (await import("@vennett/textos/messages/en/common.json")).default;
  const catalogos: Record<"es" | "en", Record<string, string>> = {
    es: { ...cuentaEs, ...appCuentaEs, ...authEs, ...comunEs },
    en: { ...cuentaEn, ...appCuentaEn, ...authEn, ...comunEn },
  };
  return {
    ...(await importOriginal<object>()),
    useLocale: () => estado.locale,
    useTranslations: () => (key: string, values?: Record<string, string>) =>
      (catalogos[estado.locale][key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? `{${name}}`),
  };
});

vi.mock("@/lib/liga/supabase", () => ({ useSupabase: () => estado.sb }));
vi.mock("@/lib/liga/api", () => ({
  getGrantsOAuth: async (sb: { auth: { oauth: { listGrants: () => Promise<{ data: unknown; error: unknown }> } } }) => {
    const res = await sb.auth.oauth.listGrants();
    if (res.error || !Array.isArray(res.data)) throw new Error("grants");
    return res.data;
  },
  getPermisosMcp: (...args: unknown[]) => estado.getPermisosMcp(...args),
  guardarPermisoMcp: (...args: unknown[]) => estado.guardarPermisoMcp(...args),
  borrarPermisoMcp: (...args: unknown[]) => estado.borrarPermisoMcp(...args),
  getYo: (...args: unknown[]) => estado.getYo(...args),
  confirmarPermisoMcp: (...args: unknown[]) => estado.confirmarPermisoMcp(...args),
}));
vi.mock("./asistentes/habilitado", () => ({
  asistentesMcpHabilitado: () => estado.habilitado,
}));
vi.mock("../_sesion/SesionContext", () => ({
  useSesion: () => ({ yo: estado.yo }),
}));

import { AsistentesCuenta } from "./AsistentesCuenta";
import { desmontarCuenta, montarEnCuenta, navFalsa } from "./pruebas";

const claudeGrant: OAuthGrant = {
  client: { id: "client-claude", name: "Claude", uri: "https://claude.ai", logo_uri: "" },
  scopes: ["read"],
  granted_at: "2026-06-15T10:00:00Z",
};

const mistralGrant: OAuthGrant = {
  client: { id: "client-mistral", name: "Mistral Vibe", uri: "https://chat.mistral.ai", logo_uri: "" },
  scopes: ["read"],
  granted_at: "2026-12-03T10:00:00Z",
};

const sinNombreGrant: OAuthGrant = {
  client: { id: "client-anon", name: "   ", uri: "", logo_uri: "" },
  scopes: ["read"],
  granted_at: "2025-02-01T10:00:00Z",
};

function clic(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function botonConTexto(el: HTMLElement, texto: string): HTMLButtonElement {
  const b = [...el.querySelectorAll<HTMLButtonElement>("button")].find((btn) => btn.textContent?.includes(texto));
  if (!b) throw new Error(`Boton no encontrado: ${texto}`);
  return b;
}

async function esperar() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  estado.habilitado = true;
  estado.locale = "es";
  estado.listGrants.mockReset();
  estado.revokeGrant.mockReset();
  estado.getPermisosMcp.mockReset();
  estado.guardarPermisoMcp.mockReset();
  estado.borrarPermisoMcp.mockReset();
  reiniciarCapasParaTest();
  window.history.replaceState({}, "", "/");
  estado.clipboardWrite.mockReset().mockResolvedValue(undefined);
  estado.windowOpen.mockReset();
  estado.getPermisosMcp.mockResolvedValue([]);
  estado.guardarPermisoMcp.mockResolvedValue({
    client_id: "client-claude",
    borradores: true,
    actualizado_en: "2026-12-15T20:00:00Z",
    confirmado_aal2_en: "2026-12-26T09:00:00Z",
  });
  estado.borrarPermisoMcp.mockResolvedValue(true);
  estado.getYo.mockReset().mockResolvedValue({ aal2: false });
  estado.yo = { aal2: false };
  estado.confirmarPermisoMcp.mockReset().mockResolvedValue({
    client_id: "client-claude", borradores: false, actualizado_en: "2026-12-15T20:00:00Z",
    confirmado_aal2_en: "2026-12-26T10:00:00Z",
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: estado.clipboardWrite },
  });
  vi.stubGlobal("open", estado.windowOpen);
  estado.sb = {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
      oauth: {
        listGrants: estado.listGrants,
        revokeGrant: estado.revokeGrant,
      },
    },
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  desmontarCuenta();
});

describe("AsistentesCuenta", () => {
  it("no pinta nada si el flag esta desactivado", () => {
    estado.habilitado = false;
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    expect(el.innerHTML).toBe("");
    expect(estado.listGrants).not.toHaveBeenCalled();
    expect(estado.getPermisosMcp).not.toHaveBeenCalled();
  });

  it("muestra esqueleto mientras carga y luego la lista de conectados y conectar otro", async () => {
    let resolver!: (v: { data: OAuthGrant[]; error: null }) => void;
    estado.listGrants.mockReturnValue(
      new Promise((r) => {
        resolver = r;
      }),
    );

    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(el.querySelectorAll(".cu-esq").length).toBeGreaterThan(0);

    await act(async () => {
      resolver({ data: [claudeGrant, mistralGrant, sinNombreGrant], error: null });
    });

    expect(el.querySelector('[aria-busy="true"]')).toBeNull();
    expect(el.textContent).toContain("Claude");
    expect(el.textContent).not.toContain("Conectado el");
    expect(el.textContent).toContain("Mistral Vibe");
    expect(el.textContent).toContain("Asistente sin nombre");
    expect(el.textContent).toContain("Conectar otro");
    expect(el.textContent).toContain("ChatGPT");
    expect(el.textContent).toContain("Planes Business, Enterprise y Edu");
    expect(el.textContent).toContain("Perplexity");
    expect(el.textContent).toContain("Web y Mac");
    // Marca oficial para conocidos y neutra para desconocidos.
    expect(el.querySelector('[data-proveedor="claude"]')).not.toBeNull();
    expect(el.querySelector('[data-proveedor="mistralai"]')).not.toBeNull();
    expect(el.querySelector('[data-proveedor="otro"]')).not.toBeNull();
  });

  it("sin conectados muestra los cuatro proveedores, nota de otros y direccion copiable", async () => {
    estado.listGrants.mockResolvedValue({ data: [], error: null });
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    expect(el.textContent).toContain("Claude");
    expect(el.textContent).toContain("Todos los planes. Se añade desde la web");
    expect(el.textContent).toContain("ChatGPT");
    expect(el.textContent).toContain("Mistral Vibe");
    expect(el.textContent).toContain("Perplexity");
    expect(el.textContent).not.toContain("Conectar otro");
    expect(el.textContent).toContain("Gemini");

    const dirBtn = el.querySelector<HTMLButtonElement>(".cu-asist-dir")!;
    expect(dirBtn.textContent).toContain("https://vennett.app/api/mcp/me");
    await act(async () => {
      clic(dirBtn);
    });
    expect(estado.clipboardWrite).toHaveBeenCalledWith("https://vennett.app/api/mcp/me");
    expect(dirBtn.textContent).toContain("Copiada");
    expect(el.querySelector('a[href="/mcp"]')?.textContent).toBe("Qué puede hacer");
  });

  it("en inglés enlaza a /en/mcp", async () => {
    estado.locale = "en";
    estado.listGrants.mockResolvedValue({ data: [], error: null });
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();
    expect(el.querySelector('a[href="/en/mcp"]')?.textContent).toBe("What it can do");
  });

  it("muestra el enlace aunque ya haya conectados y la dirección se copia una sola vez al final", async () => {
    estado.listGrants.mockResolvedValue({ data: [claudeGrant], error: null });
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();
    expect(el.querySelector('a[href="/mcp"]')?.textContent).toBe("Qué puede hacer");
    expect(el.querySelector(".cu-asist-vacio")).toBeNull();
    const dirs = [...el.querySelectorAll<HTMLButtonElement>(".cu-asist-lista > .cu-asist-dir")];
    expect(dirs).toHaveLength(1);
    expect(dirs[0]!.textContent).toContain("https://vennett.app/api/mcp/me");
    await act(async () => {
      clic(dirs[0]!);
    });
    expect(estado.clipboardWrite).toHaveBeenCalledWith("https://vennett.app/api/mcp/me");
  });

  it("muestra la guia de Claude con Your own OAuth client y su identificador publico, sin inventar otros", async () => {
    estado.listGrants.mockResolvedValue({ data: [], error: null });
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    clic(botonConTexto(el, "Claude"));
    expect(el.textContent).toContain("Your own OAuth client");
    expect(el.textContent).toContain("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");
    expect(el.textContent).toContain("https://vennett.app/api/mcp/me");

    await act(async () => {
      clic(botonConTexto(el, "dcb0bc49-b1b6-4b63-ab83-04b8163d3045"));
    });
    expect(estado.clipboardWrite).toHaveBeenCalledWith("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");

    await act(async () => {
      clic(botonConTexto(el, "Copiar y abrir claude.ai"));
    });
    expect(estado.clipboardWrite).toHaveBeenCalledWith("https://vennett.app/api/mcp/me");
    expect(estado.windowOpen).toHaveBeenCalledWith("https://claude.ai", "_blank", "noopener,noreferrer");

    // Volver y abrir ChatGPT: no inventa client_id.
    clic(botonConTexto(el, "Asistentes"));
    clic(botonConTexto(el, "ChatGPT"));
    expect(el.textContent).toContain("Add custom MCP server");
    expect(el.textContent).not.toContain("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");
    expect(el.textContent).not.toContain("Identificador de cliente");
  });

  it("muestra el detalle con permisos, interruptor de borradores con rollback y texto veraz de correo", async () => {
    estado.listGrants.mockResolvedValue({ data: [claudeGrant, sinNombreGrant], error: null });
    estado.getPermisosMcp.mockResolvedValue([
      { client_id: "client-claude", borradores: true, actualizado_en: "2026-12-15T20:00:00Z" },
    ]);
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    clic(botonConTexto(el, "Claude"));
    expect(el.textContent).toContain("Puede leer");
    expect(el.textContent).toContain("Tus estrategias y posiciones");
    expect(el.textContent).toContain("Puede escribir");
    expect(el.textContent).toContain("Vennett no envía");
    expect(el.textContent).toContain("Conectado el 15 de junio");
    expect(el.textContent).toContain("la credencial de acceso sí puede consultarlo");
    expect(el.textContent).not.toContain("Nunca ve");
    const swClaude = el.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(swClaude.getAttribute("aria-checked")).toBe("true");

    // Volver y abrir el asistente sin nombre para probar rollback del interruptor.
    clic(botonConTexto(el, "Asistentes"));
    clic(botonConTexto(el, "Asistente sin nombre"));
    const swAnon = el.querySelector<HTMLButtonElement>('button[role="switch"]')!;
    expect(swAnon.getAttribute("aria-checked")).toBe("false");

    let resolverPut!: (v: unknown) => void;
    estado.guardarPermisoMcp.mockReturnValueOnce(
      new Promise((r) => {
        resolverPut = r;
      }),
    );
    clic(swAnon);
    expect(swAnon.getAttribute("aria-checked")).toBe("true");
    expect(estado.guardarPermisoMcp).toHaveBeenCalledWith("client-anon", true);

    await act(async () => {
      resolverPut("Error al guardar");
    });
    expect(swAnon.getAttribute("aria-checked")).toBe("false");
    expect(el.querySelector('[role="alert"]')?.textContent).toContain("No se pudo guardar el permiso de borradores");
  });

  it("pide confirmacion inline sin decir al instante, respeta cancelar y revoca al confirmar", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.revokeGrant.mockResolvedValue({ data: {}, error: null });
    const nav = navFalsa();
    const { el } = montarEnCuenta(createElement(AsistentesCuenta), nav);
    await esperar();

    clic(botonConTexto(el, "Claude"));
    clic(botonConTexto(el, "Desconectar"));
    expect(el.textContent).toContain("hasta una hora");
    expect(el.textContent).not.toContain("al instante");
    expect(estado.revokeGrant).not.toHaveBeenCalled();

    // Cancelar cierra la confirmacion sin revocar.
    clic(botonConTexto(el, "Cancelar"));
    expect(estado.revokeGrant).not.toHaveBeenCalled();

    // Confirmar revoca, borra permiso, refresca y avisa.
    clic(botonConTexto(el, "Desconectar"));
    await act(async () => {
      clic(botonConTexto(el, "Desconectar Claude"));
    });

    expect(estado.revokeGrant).toHaveBeenCalledWith({ clientId: "client-claude" });
    expect(estado.borrarPermisoMcp).toHaveBeenCalledWith("client-claude");
    expect(estado.borrarPermisoMcp).toHaveBeenCalledTimes(1);
    expect(estado.listGrants).toHaveBeenCalledTimes(2);
    expect(nav.avisar).toHaveBeenCalledWith("Claude desconectado");
    expect(el.textContent).toContain("Todos los planes. Se añade desde la web");
  });

  it("reintenta una vez borrar permiso al desconectar y completa aunque DELETE falle", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.revokeGrant.mockResolvedValue({ data: {}, error: null });
    estado.borrarPermisoMcp.mockResolvedValue("Error de red");
    const nav = navFalsa();
    const { el } = montarEnCuenta(createElement(AsistentesCuenta), nav);
    await esperar();

    clic(botonConTexto(el, "Claude"));
    clic(botonConTexto(el, "Desconectar"));
    await act(async () => {
      clic(botonConTexto(el, "Desconectar Claude"));
    });

    expect(estado.revokeGrant).toHaveBeenCalledWith({ clientId: "client-claude" });
    expect(estado.borrarPermisoMcp).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(nav.avisar).toHaveBeenCalledWith("Claude desconectado");
  });

  it("muestra error inline y reintentar si falla la carga", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: null, error: { message: "boom" } })
      .mockResolvedValueOnce({ data: [claudeGrant], error: null });
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain("No se pudieron cargar");
    await act(async () => {
      clic(botonConTexto(el, "Reintentar"));
    });
    expect(estado.listGrants).toHaveBeenCalledTimes(2);
    expect(el.textContent).toContain("Claude");
  });

  it("muestra error inline y permite reintentar si falla revokeGrant", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.revokeGrant
      .mockResolvedValueOnce({ data: null, error: { message: "fail" } })
      .mockResolvedValueOnce({ data: {}, error: null });

    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    clic(botonConTexto(el, "Claude"));
    clic(botonConTexto(el, "Desconectar"));
    await act(async () => {
      clic(botonConTexto(el, "Desconectar Claude"));
    });

    expect(el.querySelector('[role="alert"]')?.textContent).toContain("No se pudo desconectar Claude");
    await act(async () => {
      clic(botonConTexto(el, "Reintentar"));
    });

    expect(estado.revokeGrant).toHaveBeenCalledTimes(2);
  });

  it("protege contra doble clic mientras revoca", async () => {
    let finRevocar!: (v: { data: Record<string, never>; error: null }) => void;
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.revokeGrant.mockReturnValue(
      new Promise((r) => {
        finRevocar = r;
      }),
    );

    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    clic(botonConTexto(el, "Claude"));
    clic(botonConTexto(el, "Desconectar"));
    const btnConfirmar = botonConTexto(el, "Desconectar Claude");
    await act(async () => {
      btnConfirmar.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      btnConfirmar.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(estado.revokeGrant).toHaveBeenCalledTimes(1);
    expect(btnConfirmar.disabled).toBe(true);

    await act(async () => {
      finRevocar({ data: {}, error: null });
    });
    expect(el.textContent).toContain("Todos los planes. Se añade desde la web");
  });

  it("con sesión aal2 y asistente sin confirmar ofrece reconfirmar con el código una vez", async () => {
    estado.listGrants.mockResolvedValue({ data: [claudeGrant], error: null });
    estado.getPermisosMcp.mockResolvedValue([
      { client_id: "client-claude", borradores: true, actualizado_en: "2026-12-15T20:00:00Z",
        confirmado_aal2_en: null },
    ]);
    estado.yo = { aal2: true };
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();
    clic(botonConTexto(el, "Claude"));
    expect(el.textContent).toContain("Confirmar con el código");
    clic(botonConTexto(el, "Confirmar con el código"));
    await esperar();
    expect(estado.confirmarPermisoMcp).toHaveBeenCalledWith("client-claude");
    expect(el.textContent).not.toContain("se conectó antes de activar el segundo paso");
  });

  it("la lista señala al asistente que falta por confirmar, y deja de hacerlo al confirmarlo", async () => {
    estado.listGrants.mockResolvedValue({ data: [claudeGrant], error: null });
    estado.getPermisosMcp.mockResolvedValue([
      { client_id: "client-claude", borradores: true, actualizado_en: "2026-12-15T20:00:00Z",
        confirmado_aal2_en: null },
    ]);
    estado.yo = { aal2: true };
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();
    const fila = () => el.querySelector(".cu-asist-conectados .cu-asist-fila")!;
    expect(fila().textContent).toContain("Confirmar con el código");
    clic(botonConTexto(el, "Claude"));
    clic(botonConTexto(el, "Confirmar con el código"));
    await esperar();
    clic(botonConTexto(el, "‹"));
    expect(fila().textContent).not.toContain("Confirmar con el código");
  });

  it("sin aal2 no ofrece reconfirmar aunque falte la marca", async () => {
    estado.listGrants.mockResolvedValue({ data: [claudeGrant], error: null });
    estado.getPermisosMcp.mockResolvedValue([
      { client_id: "client-claude", borradores: true, actualizado_en: "2026-12-15T20:00:00Z",
        confirmado_aal2_en: null },
    ]);
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();
    clic(botonConTexto(el, "Claude"));
    expect(el.textContent).not.toContain("Confirmar con el código");
  });
});
