// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import mensajes from "@vennett/textos/messages/es/auth.json";
import { capturarProcedencia, decodificarProcedencia, reiniciarProcedencia } from "@/lib/liga/procedencia";

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(), signInWithOAuth: vi.fn(), getNivel: vi.fn(), entrarConAlias: vi.fn(),
  solicitarCorreo: vi.fn(), misEstrategias: vi.fn(), irAPagina: vi.fn(),
}));
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => ({
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      signInWithOAuth: mocks.signInWithOAuth,
      mfa: { getAuthenticatorAssuranceLevel: mocks.getNivel },
    },
  }),
  destinoSeguro: (next: string | null, porDefecto = "/liga") => (next?.startsWith("/") ? next : porDefecto),
  codificarDestino: (next: string | null) => next,
}));
vi.mock("@/lib/navegar", () => ({ irAPagina: mocks.irAPagina }));
vi.mock("@/lib/liga/api", () => ({ entrarConAlias: mocks.entrarConAlias, misEstrategias: mocks.misEstrategias }));
vi.mock("@/lib/liga/registro", () => ({ solicitarCorreo: mocks.solicitarCorreo }));
vi.mock("../_ui/MarcoAcceso", () => ({ MarcoAcceso: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../_ui/AccesoProveedor", () => ({
  BotonGoogle: ({ texto, onClick, disabled }: { texto: string; onClick: () => void; disabled?: boolean }) =>
    createElement("button", { type: "button", onClick, disabled }, texto),
  Separador: () => null,
}));
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslations: () => (key: string) => mensajes[key as keyof typeof mensajes] ?? key,
  useLocale: () => "es",
}));
import Entrar from "./page";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  reiniciarProcedencia();
  document.documentElement.lang = "es";
  Object.defineProperty(document, "referrer", { value: "", configurable: true });
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  window.history.replaceState(null, "", "/entrar");
  reiniciarProcedencia();
  vi.resetAllMocks();
});
async function montar(email: string) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Entrar)));
  const inputs = host.querySelectorAll("input");
  await act(async () => {
    for (const [input, valor] of [[inputs[0], email], [inputs[1], "UnaClave!"]] as const) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  await act(async () => { await new Promise((resolver) => setTimeout(resolver, 0)); });
}
function loginCorrecto() {
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.getNivel.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal1" } });
}
const reenviar = () => [...host.querySelectorAll("button")].find(b => b.textContent === mensajes.auth_reenviar_confirmacion);

it("tras el error de confirmacion ofrece reenviar al correo y reutiliza el aviso", async () => {
  mocks.signInWithPassword.mockResolvedValue({ error: { code: "email_not_confirmed" } });
  mocks.solicitarCorreo.mockResolvedValue(null);
  await montar("persona@example.com");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(mensajes.auth_correo_sin_confirmar);
  expect(reenviar()).toBeDefined();
  await act(async () => reenviar()!.click());
  expect(mocks.solicitarCorreo).toHaveBeenCalledWith("/reenviar", { email: "persona@example.com", turnstile: "" });
  expect(host.querySelector('[role="status"]')?.textContent).toBe(mensajes.auth_correo_enviado_generico);
});
it("el reenvio tras el error de confirmacion conserva el next interno", async () => {
  window.history.replaceState(null, "", "/entrar?next=%2Fcrear%3Festilo%3Dcalidad");
  mocks.signInWithPassword.mockResolvedValue({ error: { code: "email_not_confirmed" } });
  mocks.solicitarCorreo.mockResolvedValue(null);
  await montar("persona@example.com");
  await act(async () => reenviar()!.click());
  expect(mocks.solicitarCorreo).toHaveBeenCalledWith("/reenviar", {
    email: "persona@example.com", turnstile: "", destino: "/crear?estilo=calidad",
  });
});
it("no ofrece reenviar con un alias aunque haya un error", async () => {
  mocks.entrarConAlias.mockResolvedValue(mensajes.auth_credenciales_incorrectas);
  await montar("persona");
  expect(reenviar()).toBeUndefined();
  expect(mocks.signInWithPassword).not.toHaveBeenCalled();
});
it("con credenciales incorrectas conserva el aviso sin ofrecer reenvio", async () => {
  mocks.signInWithPassword.mockResolvedValue({ error: { code: "invalid_credentials" } });
  await montar("persona@example.com");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(mensajes.auth_credenciales_incorrectas);
  expect(reenviar()).toBeUndefined();
});
it("con cuenta sin estrategias y sin next entra en Crear", async () => {
  loginCorrecto();
  mocks.misEstrategias.mockResolvedValue([]);
  await montar("persona@example.com");
  expect(mocks.misEstrategias).toHaveBeenCalled();
  expect(mocks.irAPagina).toHaveBeenCalledWith("/crear");
});
it("con estrategias propias mantiene el destino de siempre", async () => {
  loginCorrecto();
  mocks.misEstrategias.mockResolvedValue([{ id: "e1" }]);
  await montar("persona@example.com");
  expect(mocks.irAPagina).toHaveBeenCalledWith("/liga");
});
it("un next explicito gana aunque no haya estrategias", async () => {
  window.history.replaceState(null, "", "/entrar?next=/mias");
  loginCorrecto();
  mocks.misEstrategias.mockResolvedValue([]);
  await montar("persona@example.com");
  expect(mocks.misEstrategias).not.toHaveBeenCalled();
  expect(mocks.irAPagina).toHaveBeenCalledWith("/mias");
});
it("si falla la lectura de estrategias cae al destino de siempre sin bloquear", async () => {
  loginCorrecto();
  mocks.misEstrategias.mockRejectedValue(new Error("sin red"));
  await montar("persona@example.com");
  expect(mocks.irAPagina).toHaveBeenCalledWith("/liga");
});
it("si la lectura de estrategias devuelve error tambien cae al destino de siempre", async () => {
  loginCorrecto();
  mocks.misEstrategias.mockResolvedValue("Sin conexión");
  await montar("persona@example.com");
  expect(mocks.irAPagina).toHaveBeenCalledWith("/liga");
});
it("al pulsar Google conserva el next explicito en redirectTo", async () => {
  window.history.replaceState(null, "", "/blog/guia?utm_source=linkedin");
  capturarProcedencia();
  window.history.replaceState(null, "", "/entrar?next=/mias");
  mocks.signInWithOAuth.mockResolvedValue({ error: null });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Entrar)));
  const botonGoogle = [...host.querySelectorAll("button")].find(b => b.textContent === mensajes.auth_continuar_google);
  expect(botonGoogle).toBeDefined();
  await act(async () => botonGoogle!.click());
  expect(mocks.signInWithOAuth).toHaveBeenCalledTimes(1);
  const llamada = mocks.signInWithOAuth.mock.calls[0][0];
  expect(llamada.provider).toBe("google");
  const url = new URL(llamada.options.redirectTo);
  expect(url.pathname).toBe("/auth/callback");
  expect(url.searchParams.get("next")).toBe("/mias");
  expect(decodificarProcedencia(url.searchParams.get("de"))).toEqual({
    plataforma: "web",
    idioma: "es",
    ruta: "/blog/guia",
    utm_source: "linkedin",
  });
});
it("al pulsar Google sin next usa /liga en redirectTo", async () => {
  mocks.signInWithOAuth.mockResolvedValue({ error: null });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Entrar)));
  const botonGoogle = [...host.querySelectorAll("button")].find(b => b.textContent === mensajes.auth_continuar_google);
  await act(async () => botonGoogle!.click());
  const url = new URL(mocks.signInWithOAuth.mock.calls[0][0].options.redirectTo);
  expect(url.pathname).toBe("/auth/callback");
  expect(url.searchParams.get("next")).toBe("/liga");
});
