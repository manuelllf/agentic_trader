// @vitest-environment jsdom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OAuthGrant } from "@supabase/supabase-js";

const estado = vi.hoisted(() => ({
  habilitado: true,
  locale: "es" as "es" | "en",
  sb: null as unknown,
  listGrants: vi.fn(),
  revokeGrant: vi.fn(),
  confirmar: vi.fn(),
  getPermisosMcp: vi.fn(),
  guardarPermisoMcp: vi.fn(),
  borrarPermisoMcp: vi.fn(),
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
  getPermisosMcp: (...args: unknown[]) => estado.getPermisosMcp(...args),
  guardarPermisoMcp: (...args: unknown[]) => estado.guardarPermisoMcp(...args),
  borrarPermisoMcp: (...args: unknown[]) => estado.borrarPermisoMcp(...args),
}));
vi.mock("@/components/Confirmar", () => ({
  useConfirmar: () => ({ confirmar: estado.confirmar, dialogo: null }),
}));
vi.mock("./asistentes/habilitado", () => ({
  asistentesMcpHabilitado: () => estado.habilitado,
}));

import { AsistentesCuenta } from "./AsistentesCuenta";
import { desmontarCuenta, montarEnCuenta, navFalsa } from "./pruebas";

const claudeGrant: OAuthGrant = {
  client: { id: "client-claude", name: "Claude", uri: "https://claude.ai", logo_uri: "" },
  scopes: ["read"],
  granted_at: "2026-06-15T10:00:00Z",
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
  estado.confirmar.mockReset();
  estado.getPermisosMcp.mockReset();
  estado.guardarPermisoMcp.mockReset();
  estado.borrarPermisoMcp.mockReset();
  estado.getPermisosMcp.mockResolvedValue([]);
  estado.guardarPermisoMcp.mockResolvedValue({
    client_id: "client-claude",
    borradores: true,
    actualizado_en: "2026-12-15T20:00:00Z",
  });
  estado.borrarPermisoMcp.mockResolvedValue(true);
  estado.sb = {
    auth: {
      oauth: {
        listGrants: estado.listGrants,
        revokeGrant: estado.revokeGrant,
      },
    },
  };
});

afterEach(desmontarCuenta);

describe("AsistentesCuenta", () => {
  it("no pinta nada si el flag esta desactivado", () => {
    estado.habilitado = false;
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    expect(el.innerHTML).toBe("");
    expect(estado.listGrants).not.toHaveBeenCalled();
    expect(estado.getPermisosMcp).not.toHaveBeenCalled();
  });

  it("muestra esqueleto mientras carga y luego pinta filas, fecha y nota", async () => {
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
      resolver({ data: [claudeGrant, sinNombreGrant], error: null });
    });

    expect(el.querySelector('[aria-busy="true"]')).toBeNull();
    const filas = [...el.querySelectorAll("li.cu-fila-int")];
    expect(filas).toHaveLength(2);
    expect(filas[0].textContent).toContain("Claude");
    expect(filas[0].textContent).toContain("Conectado el 15 de junio");
    expect(filas[1].textContent).toContain("Asistente sin nombre");
    expect(filas[1].textContent).toContain("Conectado el 1 de febrero de 2025");
    expect(el.textContent).toContain("borradores");
    expect(el.textContent).toContain("hasta una hora");
  });

  it("refleja permisos de borradores por asistente y hace rollback si falla PUT", async () => {
    estado.listGrants.mockResolvedValue({ data: [claudeGrant, sinNombreGrant], error: null });
    estado.getPermisosMcp.mockResolvedValue([
      { client_id: "client-claude", borradores: true, actualizado_en: "2026-12-15T20:00:00Z" },
    ]);
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    const interruptores = [...el.querySelectorAll<HTMLButtonElement>('button[role="switch"]')];
    expect(interruptores).toHaveLength(2);
    expect(interruptores[0].getAttribute("aria-checked")).toBe("true");
    expect(interruptores[1].getAttribute("aria-checked")).toBe("false");

    let resolverPut!: (v: unknown) => void;
    estado.guardarPermisoMcp.mockReturnValueOnce(
      new Promise((r) => {
        resolverPut = r;
      }),
    );
    clic(interruptores[1]);
    expect(interruptores[1].getAttribute("aria-checked")).toBe("true");
    expect(estado.guardarPermisoMcp).toHaveBeenCalledWith("client-anon", true);

    await act(async () => {
      resolverPut("Error al guardar");
    });
    expect(interruptores[1].getAttribute("aria-checked")).toBe("false");
    expect(el.querySelector('[role="alert"]')?.textContent).toContain("No se pudo guardar el permiso de borradores");
  });

  it("muestra el estado vacio con la direccion MCP seleccionable", async () => {
    estado.listGrants.mockResolvedValue({ data: [], error: null });
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    expect(el.textContent).toContain("Ningún asistente conectado");
    const url = el.querySelector(".cu-url-mcp");
    expect(url?.textContent).toBe("https://vennett.app/api/mcp/me");
  });

  it("pide confirmacion antes de desconectar y respeta cancelar", async () => {
    estado.listGrants.mockResolvedValue({ data: [claudeGrant], error: null });
    estado.confirmar.mockResolvedValue(false);
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    const btn = el.querySelector<HTMLButtonElement>("button.peligro")!;
    await act(async () => {
      clic(btn);
    });

    expect(estado.confirmar).toHaveBeenCalledWith(
      expect.objectContaining({
        titulo: "¿Desconectar Claude?",
        texto: expect.stringContaining("dejará de leer tus datos al instante"),
        aceptar: "Desconectar",
        peligro: true,
      }),
    );
    expect(estado.revokeGrant).not.toHaveBeenCalled();
  });

  it("revoca tras confirmar, borra permiso, refresca la lista y avisa", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.confirmar.mockResolvedValue(true);
    estado.revokeGrant.mockResolvedValue({ data: {}, error: null });
    const nav = navFalsa();
    const { el } = montarEnCuenta(createElement(AsistentesCuenta), nav);
    await esperar();

    const btn = el.querySelector<HTMLButtonElement>("button.peligro")!;
    await act(async () => {
      clic(btn);
    });

    expect(estado.revokeGrant).toHaveBeenCalledWith({ clientId: "client-claude" });
    expect(estado.borrarPermisoMcp).toHaveBeenCalledWith("client-claude");
    expect(estado.borrarPermisoMcp).toHaveBeenCalledTimes(1);
    expect(estado.listGrants).toHaveBeenCalledTimes(2);
    expect(nav.avisar).toHaveBeenCalledWith("Claude desconectado");
    expect(el.textContent).toContain("Ningún asistente conectado");
  });

  it("reintenta una vez borrar permiso al desconectar y completa aunque DELETE falle", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.confirmar.mockResolvedValue(true);
    estado.revokeGrant.mockResolvedValue({ data: {}, error: null });
    estado.borrarPermisoMcp.mockResolvedValue("Error de red");
    const nav = navFalsa();
    const { el } = montarEnCuenta(createElement(AsistentesCuenta), nav);
    await esperar();

    const btn = el.querySelector<HTMLButtonElement>("button.peligro")!;
    await act(async () => {
      clic(btn);
    });

    expect(estado.revokeGrant).toHaveBeenCalledWith({ clientId: "client-claude" });
    expect(estado.borrarPermisoMcp).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(nav.avisar).toHaveBeenCalledWith("Claude desconectado");
    expect(el.textContent).toContain("Ningún asistente conectado");
  });

  it("muestra error inline y reintentar si falla la carga", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: null, error: { message: "boom" } })
      .mockResolvedValueOnce({ data: [claudeGrant], error: null });
    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain("No se pudieron cargar");
    const reintentar = [...el.querySelectorAll("button")].find((b) => b.textContent === "Reintentar")!;
    await act(async () => {
      clic(reintentar);
    });
    expect(estado.listGrants).toHaveBeenCalledTimes(2);
    expect(el.textContent).toContain("Claude");
  });

  it("muestra error inline y permite reintentar si falla revokeGrant", async () => {
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.confirmar.mockResolvedValue(true);
    estado.revokeGrant
      .mockResolvedValueOnce({ data: null, error: { message: "fail" } })
      .mockResolvedValueOnce({ data: {}, error: null });

    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    await act(async () => {
      clic(el.querySelector("button.peligro")!);
    });

    expect(el.querySelector('[role="alert"]')?.textContent).toContain("No se pudo desconectar Claude");
    const reintentar = [...el.querySelectorAll("button")].find((b) => b.textContent === "Reintentar")!;
    await act(async () => {
      clic(reintentar);
    });

    expect(estado.revokeGrant).toHaveBeenCalledTimes(2);
    expect(estado.confirmar).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain("Ningún asistente conectado");
  });

  it("protege contra doble clic mientras revoca", async () => {
    let finRevocar!: (v: { data: Record<string, never>; error: null }) => void;
    estado.listGrants
      .mockResolvedValueOnce({ data: [claudeGrant], error: null })
      .mockResolvedValueOnce({ data: [], error: null });
    estado.confirmar.mockResolvedValue(true);
    estado.revokeGrant.mockReturnValue(
      new Promise((r) => {
        finRevocar = r;
      }),
    );

    const { el } = montarEnCuenta(createElement(AsistentesCuenta));
    await esperar();

    const btn = el.querySelector<HTMLButtonElement>("button.peligro")!;
    await act(async () => {
      btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(estado.confirmar).toHaveBeenCalledTimes(1);
    expect(estado.revokeGrant).toHaveBeenCalledTimes(1);
    expect(btn.disabled).toBe(true);

    await act(async () => {
      finRevocar({ data: {}, error: null });
    });
    expect(el.textContent).toContain("Ningún asistente conectado");
  });
});
