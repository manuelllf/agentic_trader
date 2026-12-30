// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import mensajesAuth from "@vennett/textos/messages/es/auth.json";
import mensajesCuenta from "@vennett/textos/messages/es/account.json";

const mensajes = { ...mensajesAuth, ...mensajesCuenta } as typeof mensajesAuth;
import { capturarProcedencia, decodificarProcedencia, reiniciarProcedencia } from "@/lib/liga/procedencia";

const mocks = vi.hoisted(() => ({
  signInWithPassword: vi.fn(), signInWithOAuth: vi.fn(), getNivel: vi.fn(), entrarConAlias: vi.fn(),
  solicitarCorreo: vi.fn(), misEstrategias: vi.fn(), irAPagina: vi.fn(),
  listFactors: vi.fn(), challengeAndVerify: vi.fn(), solicitarRecuperacion: vi.fn(),
  getYo: vi.fn(async () => ({ alias: "marta" }) as { alias: string } | null), esperar: vi.fn(async () => {}),
}));
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => ({
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      signInWithOAuth: mocks.signInWithOAuth,
      mfa: {
        getAuthenticatorAssuranceLevel: mocks.getNivel,
        listFactors: mocks.listFactors,
        challengeAndVerify: mocks.challengeAndVerify,
      },
    },
  }),
  destinoSeguro: (next: string | null, porDefecto = "/liga") => (next?.startsWith("/") ? next : porDefecto),
  codificarDestino: (next: string | null) => next,
}));
vi.mock("@/lib/navegar", () => ({ irAPagina: mocks.irAPagina }));
vi.mock("@/lib/liga/api", () => ({
  entrarConAlias: mocks.entrarConAlias,
  misEstrategias: mocks.misEstrategias,
  getYo: async () => mocks.getYo(),
  solicitarRecuperacion: mocks.solicitarRecuperacion,
}));
vi.mock("@/lib/liga/registro", () => ({ solicitarCorreo: mocks.solicitarCorreo }));
vi.mock("../_ui/Bienvenida", async (original) => ({
  ...(await original<object>()), esperarBienvenida: async () => mocks.esperar(),
}));
vi.mock("../_ui/MarcoAcceso", () => ({ MarcoAcceso: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../_ui/AccesoProveedor", () => ({
  BotonGoogle: ({ texto, onClick, disabled }: { texto: string; onClick: () => void; disabled?: boolean }) =>
    createElement("button", { type: "button", onClick, disabled }, texto),
  Separador: () => null,
}));
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslations: () => (key: string, vars?: Record<string, unknown>) =>
    (mensajes[key as keyof typeof mensajes] ?? key).replace(/\{\w+\}/g, (m) => String(vars?.[m.slice(1, -1)] ?? m)),
  useLocale: () => "es",
}));
import Entrar from "./page";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  sessionStorage.removeItem("vennett-enlace-recuperacion");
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
it("al entrar saluda por el nombre, quita el formulario y no navega hasta acabar el saludo", async () => {
  loginCorrecto();
  mocks.getYo.mockResolvedValue({ alias: "marta" });
  let acabar = () => {};
  mocks.esperar.mockReturnValue(new Promise<void>((listo) => { acabar = listo; }));
  await montar("persona@example.com");
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Hola, marta");
  expect(host.querySelector("form")).toBeNull();
  expect(mocks.irAPagina).not.toHaveBeenCalled();
  await act(async () => acabar());
  expect(mocks.irAPagina).toHaveBeenCalledTimes(1);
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

async function entrarHastaCodigo(factores: unknown[]) {
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.getNivel.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" } });
  mocks.listFactors.mockResolvedValue({ data: { totp: factores } });
  await montar("persona@example.com");
}

const botonTexto = (texto: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === texto) as HTMLButtonElement;

async function escribirCodigo(texto: string) {
  const inputs = host.querySelectorAll<HTMLInputElement>("fieldset input");
  const primero = inputs[0];
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(primero, texto);
    primero.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("con dos métodos se elige cuál comprueba; el sin nombre va como Método 2 y el alta a medias no aparece", async () => {
  const hoy = new Date().toISOString();
  await entrarHastaCodigo([
    { id: "f1", status: "verified", friendly_name: "Móvil", created_at: hoy },
    { id: "f2", status: "verified", friendly_name: null, created_at: null },
    { id: "f3", status: "unverified", friendly_name: "A medias", created_at: hoy },
  ]);
  const grupo = host.querySelector('[role="radiogroup"]');
  expect(grupo).not.toBeNull();
  expect(grupo!.textContent).toContain("Móvil");
  expect(grupo!.textContent).toContain("Añadido hoy");
  expect(grupo!.textContent).toContain("Método 2");
  expect(grupo!.textContent).not.toContain("A medias");
  const opciones = [...grupo!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  expect(opciones).toHaveLength(2);
  await act(async () => { opciones[1].click(); });
  expect(opciones[1].getAttribute("aria-checked")).toBe("true");
  mocks.challengeAndVerify.mockResolvedValue({ error: null });
  mocks.misEstrategias.mockResolvedValue([{ id: "e1" }]);
  await escribirCodigo("123456");
  await act(async () => {
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  expect(mocks.challengeAndVerify).toHaveBeenCalledWith({ factorId: "f2", code: "123456" });
  expect(mocks.irAPagina).toHaveBeenCalledWith("/liga");
});

it("«He perdido el móvil» una vez aunque se pulse dos veces, y enseña la fecha de vuelta", async () => {
  await entrarHastaCodigo([{ id: "f1", status: "verified", friendly_name: "Móvil", created_at: null }]);
  let resolver!: (v: unknown) => void;
  mocks.solicitarRecuperacion.mockImplementation(() => new Promise((r) => { resolver = r; }));
  const boton = botonTexto(mensajes.auth_perdi_movil);
  expect(boton).toBeTruthy();
  await act(async () => { boton.click(); });
  await act(async () => { boton.click(); });
  expect(mocks.solicitarRecuperacion).toHaveBeenCalledTimes(1);
  await act(async () => { resolver({ estado: "ok", listaEn: "2026-12-29T10:00:00.000Z" }); });
  expect(host.textContent).toContain("Te hemos enviado un correo. El 29 de diciembre te llegará otro para seguir.");
  await act(async () => { botonTexto(mensajes.auth_entendido).click(); });
  expect(host.textContent).toContain(mensajes.auth_codigo_instrucciones);
});

it("la recuperación ya pendiente enseña su fecha; la cuenta admin, su aviso", async () => {
  await entrarHastaCodigo([{ id: "f1", status: "verified", friendly_name: "Móvil", created_at: null }]);
  mocks.solicitarRecuperacion.mockResolvedValue({ estado: "pendiente", listaEn: "2026-12-29T10:00:00.000Z" });
  await act(async () => { botonTexto(mensajes.auth_perdi_movil).click(); });
  expect(host.querySelector('[role="status"]')?.textContent)
    .toContain("Ya hay una recuperación en curso. Podrás seguir el 29 de diciembre.");
  await act(async () => { botonTexto(mensajes.auth_entendido).click(); });
  mocks.solicitarRecuperacion.mockResolvedValue({ estado: "admin" });
  await act(async () => { botonTexto(mensajes.auth_perdi_movil).click(); });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Tu cuenta necesita el método de respaldo.");
});

it("sin red o sin clave en el servidor, el error se enseña y se puede reintentar", async () => {
  await entrarHastaCodigo([{ id: "f1", status: "verified", friendly_name: "Móvil", created_at: null }]);
  mocks.solicitarRecuperacion.mockResolvedValue({ estado: "error", mensaje: "" });
  await act(async () => { botonTexto(mensajes.auth_perdi_movil).click(); });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(mensajes.auth_recuperacion_error);
  mocks.solicitarRecuperacion.mockResolvedValue({ estado: "error", mensaje: "La recuperación todavía no está disponible." });
  await act(async () => { botonTexto(mensajes.auth_perdi_movil).click(); });
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("La recuperación todavía no está disponible.");
});

it("con el enlace de recuperación guardado entra directo a recuperar, sin pedir el código del móvil perdido", async () => {
  sessionStorage.setItem("vennett-enlace-recuperacion",
    JSON.stringify({ token: "secreto123", accion: "ejecutar" }));
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.getNivel.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" } });
  mocks.listFactors.mockResolvedValue({ data: { totp: [{ id: "f1", status: "verified", friendly_name: "Móvil", created_at: null }] } });
  await montar("persona@example.com");
  expect(mocks.irAPagina).toHaveBeenCalledWith("/recuperar-acceso");
  expect(host.textContent).not.toContain(mensajes.auth_codigo_instrucciones);
  // El token sigue guardado para la página del enlace, nunca en la dirección.
  expect(sessionStorage.getItem("vennett-enlace-recuperacion")).toContain("secreto123");
  for (const llamada of mocks.irAPagina.mock.calls) {
    expect(String(llamada[0])).not.toContain("secreto123");
  }
});

it("sin enlace de recuperación, un destino normal sigue pidiendo el código", async () => {
  sessionStorage.removeItem("vennett-enlace-recuperacion");
  window.history.replaceState(null, "", "/entrar?next=/cuenta");
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  mocks.getNivel.mockResolvedValue({ data: { currentLevel: "aal1", nextLevel: "aal2" } });
  mocks.listFactors.mockResolvedValue({ data: { totp: [{ id: "f1", status: "verified", friendly_name: "Móvil", created_at: null }] } });
  await montar("persona@example.com");
  expect(host.textContent).toContain(mensajes.auth_codigo_instrucciones);
  expect(mocks.irAPagina).not.toHaveBeenCalledWith("/recuperar-acceso");
});

it("con varios métodos, las flechas mueven el foco y la elección, con tabindex rodante", async () => {
  await entrarHastaCodigo([
    { id: "f1", status: "verified", friendly_name: "Móvil", created_at: null },
    { id: "f2", status: "verified", friendly_name: "Gestor de claves", created_at: null },
  ]);
  const grupo = host.querySelector('[role="radiogroup"]') as HTMLElement;
  expect(grupo.className).toContain("sg-metodos");
  const botones = [...grupo.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  expect(botones).toHaveLength(2);
  expect(botones[0].tabIndex).toBe(0);
  expect(botones[1].tabIndex).toBe(-1);
  botones[0].focus();
  await act(async () => {
    botones[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  });
  expect(botones[1].getAttribute("aria-checked")).toBe("true");
  expect(document.activeElement).toBe(botones[1]);
  expect(botones[1].tabIndex).toBe(0);
  expect(botones[0].tabIndex).toBe(-1);
});
