// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import mensajesAuth from "@vennett/textos/messages/es/auth.json";
import mensajesCuenta from "@vennett/textos/messages/es/account.json";

const mensajes = { ...mensajesAuth, ...mensajesCuenta } as Record<string, string>;

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(), getNivel: vi.fn(), irAPagina: vi.fn(),
  cancelarRecuperacion: vi.fn(), ejecutarRecuperacion: vi.fn(),
}));
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => ({
    auth: {
      getSession: mocks.getSession,
      mfa: { getAuthenticatorAssuranceLevel: mocks.getNivel },
    },
  }),
}));
vi.mock("@/lib/navegar", () => ({ irAPagina: mocks.irAPagina }));
vi.mock("@/lib/liga/api", () => ({
  cancelarRecuperacion: mocks.cancelarRecuperacion,
  ejecutarRecuperacion: mocks.ejecutarRecuperacion,
}));
vi.mock("@/app/(liga)/_ui/MarcoAcceso", () => ({
  MarcoAcceso: ({ children, titular }: { children: React.ReactNode; titular?: string }) =>
    createElement("div", null, titular ? createElement("h1", null, titular) : null, children),
}));
vi.mock("@/app/(liga)/_ui", () => ({
  Boton: ({ children, onClick, disabled, type }: {
    children: React.ReactNode; onClick?: () => void; disabled?: boolean; type?: string;
  }) => createElement("button", { type: type ?? "button", onClick, disabled }, children),
}));
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
    (mensajes[key] ?? key).replace(/\{\w+\}/g, (m) => String(vars?.[m.slice(1, -1)] ?? m)),
  useLocale: () => "es",
}));
import RecuperarPage from "./page";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;

function sesionFuera() { mocks.getSession.mockResolvedValue({ data: { session: null } }); }
function sesionAal1() {
  mocks.getSession.mockResolvedValue({ data: { session: { user: { id: "u1" } } } });
  mocks.getNivel.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" } });
}

beforeEach(() => {
  sessionStorage.clear();
  sesionFuera();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  window.history.replaceState(null, "", "/recuperar-acceso");
  sessionStorage.clear();
  vi.resetAllMocks();
});

async function montar(href: string) {
  window.history.replaceState(null, "", href);
  await act(async () => root.render(createElement(RecuperarPage)));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const boton = (texto: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === texto) as HTMLButtonElement;

it("abrirla no hace nada y el token sale de la dirección", async () => {
  await montar("/recuperar-acceso#token=secreto123&accion=cancelar");
  expect(window.location.search).toBe("");
  expect(window.location.hash).toBe("");
  expect(sessionStorage.getItem("vennett-enlace-recuperacion")).toContain("secreto123");
  expect(mocks.cancelarRecuperacion).not.toHaveBeenCalled();
  expect(mocks.ejecutarRecuperacion).not.toHaveBeenCalled();
  expect(boton(mensajes.account_recuperacion_cancelar_boton)).toBeTruthy();
  expect(host.textContent).toContain("Si no has sido tú, cancela la solicitud.");
});

it("cancelar pide una vez y enseña la cancelada con salida a la cuenta", async () => {
  mocks.cancelarRecuperacion.mockResolvedValue({ estado: "ok" });
  await montar("/recuperar-acceso#token=secreto123&accion=cancelar");
  await act(async () => { boton(mensajes.account_recuperacion_cancelar_boton).click(); });
  expect(mocks.cancelarRecuperacion).toHaveBeenCalledWith("secreto123");
  expect(host.textContent).toContain(mensajes.account_recuperacion_cancelada);
  await act(async () => { boton(mensajes.account_recuperacion_ir_cuenta).click(); });
  expect(mocks.irAPagina).toHaveBeenCalledWith("/cuenta");
});

it("sin sesión, seguir lleva a entrar sin token en la dirección y lo guarda para la vuelta", async () => {
  await montar("/recuperar-acceso#token=secreto123&accion=ejecutar");
  await act(async () => { boton(mensajes.account_recuperacion_continuar_boton).click(); });
  expect(mocks.irAPagina).toHaveBeenCalledWith("/entrar");
  for (const llamada of mocks.irAPagina.mock.calls) {
    expect(String(llamada[0])).not.toContain("secreto123");
  }
  expect(sessionStorage.getItem("vennett-enlace-recuperacion")).toContain("secreto123");
});

it("con sesión aal1, confirmar ejecuta y deja el fin con alta nueva", async () => {
  sesionAal1();
  mocks.ejecutarRecuperacion.mockResolvedValue({ estado: "ok" });
  await montar("/recuperar-acceso#token=secreto123&accion=ejecutar");
  expect(boton(mensajes.account_recuperacion_entrar_clave_boton)).toBeTruthy();
  await act(async () => { boton(mensajes.account_recuperacion_entrar_clave_boton).click(); });
  expect(mocks.ejecutarRecuperacion).toHaveBeenCalledWith("secreto123");
  expect(sessionStorage.getItem("vennett-enlace-recuperacion")).toBeNull();
  expect(host.textContent).toContain("Método quitado. Entra otra vez y activa uno nuevo.");
  await act(async () => { boton(mensajes.account_recuperacion_hecha_boton).click(); });
  expect(decodeURIComponent(mocks.irAPagina.mock.calls[0][0] as string))
    .toContain("/cuenta/verificacion");
});

it("un token ya usado enseña que no vale, sin reintentar la ejecución", async () => {
  sesionAal1();
  mocks.ejecutarRecuperacion.mockResolvedValue({ estado: "no_valido" });
  await montar("/recuperar-acceso#token=usado&accion=ejecutar");
  await act(async () => { boton(mensajes.account_recuperacion_entrar_clave_boton).click(); });
  expect(host.textContent).toContain(mensajes.account_recuperacion_no_valido);
  await act(async () => { boton(mensajes.account_recuperacion_entrar).click(); });
  expect(mocks.irAPagina).toHaveBeenCalledWith("/entrar");
  expect(mocks.ejecutarRecuperacion).toHaveBeenCalledTimes(1);
});

it("un fallo de red enseña el error con reintento, que vuelve a funcionar", async () => {
  mocks.cancelarRecuperacion
    .mockResolvedValueOnce({ estado: "error", mensaje: "sin red" })
    .mockResolvedValue({ estado: "ok" });
  await montar("/recuperar-acceso#token=secreto123&accion=cancelar");
  await act(async () => { boton(mensajes.account_recuperacion_cancelar_boton).click(); });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(mensajes.account_recuperacion_error);
  await act(async () => { boton(mensajes.account_reintentar).click(); });
  expect(mocks.cancelarRecuperacion).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain(mensajes.account_recuperacion_cancelada);
});

it("sin token o con acción desconocida sale directamente que no vale", async () => {
  await montar("/recuperar-acceso#accion=ejecutar");
  expect(host.textContent).toContain(mensajes.account_recuperacion_no_valido);
  expect(mocks.ejecutarRecuperacion).not.toHaveBeenCalled();
});
