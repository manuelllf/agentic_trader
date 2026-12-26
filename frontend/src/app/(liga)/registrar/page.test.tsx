// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import mensajes from "@vennett/textos/messages/es/auth.json";
import { capturarProcedencia, decodificarProcedencia, reiniciarProcedencia } from "@/lib/liga/procedencia";

const mocks = vi.hoisted(() => ({
  acceso: null as null | { registro_abierto: boolean; correo_disponible: boolean },
  idioma: "es",
  solicitarCorreo: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithOAuth: vi.fn(),
  irAPagina: vi.fn(),
}));
vi.mock("@/lib/liga/supabase", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSupabase: () => ({
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      signInWithOAuth: mocks.signInWithOAuth,
    },
  }),
}));
vi.mock("@/lib/navegar", () => ({ irAPagina: mocks.irAPagina }));
vi.mock("@/lib/liga/registro", () => ({
  useAccesoCorreo: () => mocks.acceso,
  claveValida: () => true,
  requisitosClave: () => ({ longitud: false, mayuscula: false, simbolo: false }),
  solicitarCorreo: mocks.solicitarCorreo,
}));
vi.mock("@/components/TurnstileWidget", () => ({ default: () => null }));
vi.mock("../_ui/MarcoAcceso", () => ({ MarcoAcceso: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("../_ui/AccesoProveedor", () => ({
  BotonGoogle: ({ texto, onClick, disabled }: { texto: string; onClick: () => void; disabled?: boolean }) =>
    createElement("button", { type: "button", onClick, disabled }, texto),
  Separador: () => null,
}));
vi.mock("next-intl", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocale: () => mocks.idioma,
  useTranslations: () => Object.assign(
    (key: string) => mensajes[key as keyof typeof mensajes] ?? key,
    { rich: (key: string) => mensajes[key as keyof typeof mensajes] ?? key },
  ),
}));
import Registrar from "./page";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  mocks.idioma = "es";
  reiniciarProcedencia();
  document.documentElement.lang = "es";
  Object.defineProperty(document, "referrer", { value: "", configurable: true });
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  window.history.replaceState(null, "", "/registrar");
  reiniciarProcedencia();
  vi.resetAllMocks();
});
async function montar() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Registrar)));
}

it("con el registro cerrado muestra el aviso y el paso a entrar, sin formulario", async () => {
  mocks.acceso = { registro_abierto: false, correo_disponible: false };
  await montar();
  expect(host.querySelector("form")).toBeNull();
  expect(host.querySelector('[role="status"]')?.textContent).toBe(mensajes.auth_registro_cerrado);
  expect(host.querySelector('a[href="/entrar"]')?.textContent).toBe(mensajes.auth_entrar);
});

it("con el registro abierto pide correo, usuario, edad y contraseña en cajas, sin avisos del navegador", async () => {
  mocks.acceso = { registro_abierto: true, correo_disponible: true };
  await montar();
  expect(host.querySelector("form")?.hasAttribute("novalidate")).toBe(true);
  const marcadores = [...host.querySelectorAll("input")].map(input => input.placeholder);
  for (const texto of [mensajes.auth_campo_correo, mensajes.auth_campo_usuario, mensajes.auth_campo_edad, mensajes.auth_contrasena]) {
    expect(marcadores).toContain(texto);
  }
});

it("no envía si falta algún campo y lo dice en el aviso", async () => {
  mocks.acceso = { registro_abierto: true, correo_disponible: true };
  await montar();
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(mocks.solicitarCorreo).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(mensajes.auth_completa_campos);
});

it("al pulsar Google conserva el next explicito en redirectTo", async () => {
  window.history.replaceState(null, "", "/blog/guia?utm_source=linkedin");
  capturarProcedencia();
  window.history.replaceState(null, "", "/registrar?next=/mias");
  mocks.acceso = { registro_abierto: true, correo_disponible: true };
  mocks.signInWithOAuth.mockResolvedValue({ error: null });
  await montar();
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

it("el alta por correo envia la procedencia capturada en memoria", async () => {
  window.history.replaceState(null, "", "/como-funciona?utm_source=x");
  capturarProcedencia();
  window.history.replaceState(null, "", "/registrar");
  mocks.acceso = { registro_abierto: true, correo_disponible: true };
  mocks.solicitarCorreo.mockResolvedValue(null);
  mocks.signInWithPassword.mockResolvedValue({ error: new Error("confirmar") });
  await montar();
  const inputs = [...host.querySelectorAll("input")];
  const valores: [HTMLInputElement, string][] = [
    [inputs.find(i => i.type === "email")!, "ana@example.com"],
    [inputs.find(i => i.type === "text")!, "ana_1"],
    [inputs.find(i => i.type === "password")!, "UnaClave!"],
    [inputs.find(i => i.type === "number")!, "30"],
  ];
  await act(async () => {
    for (const [input, valor] of valores) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const check = inputs.find(i => i.type === "checkbox")!;
    check.click();
  });
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(mocks.solicitarCorreo).toHaveBeenCalledWith("", expect.objectContaining({
    email: "ana@example.com",
    alias: "ana_1",
    procedencia: { plataforma: "web", idioma: "es", ruta: "/como-funciona", utm_source: "x" },
  }));
});

async function rellenarYEnviar() {
  const inputs = [...host.querySelectorAll("input")];
  const valores: [HTMLInputElement, string][] = [
    [inputs.find(i => i.type === "email")!, "ana@example.com"],
    [inputs.find(i => i.type === "text")!, "ana_1"],
    [inputs.find(i => i.type === "password")!, "UnaClave!"],
    [inputs.find(i => i.type === "number")!, "30"],
  ];
  await act(async () => {
    for (const [input, valor] of valores) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    inputs.find(i => i.type === "checkbox")!.click();
  });
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}

function altaPreparada() {
  mocks.acceso = { registro_abierto: true, correo_disponible: true };
  mocks.solicitarCorreo.mockResolvedValue(null);
}

it("el alta por correo con next interno va a ese destino al iniciar sesion", async () => {
  window.history.replaceState(null, "", "/registrar?next=%2Fcrear%3Festilo%3Ddividendo");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  await montar();
  await rellenarYEnviar();
  expect(mocks.irAPagina).toHaveBeenCalledWith("/crear?estilo=dividendo");
});

it("el alta por correo con un next externo cae a /liga", async () => {
  window.history.replaceState(null, "", "/registrar?next=https%3A%2F%2Fevil.example%2Fphish");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  await montar();
  await rellenarYEnviar();
  expect(mocks.irAPagina).toHaveBeenCalledWith("/liga");
});

it("el alta por correo con un next de protocolo relativo cae a /liga", async () => {
  window.history.replaceState(null, "", "/registrar?next=%2F%2Fevil.example%2Fphish");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  await montar();
  await rellenarYEnviar();
  expect(mocks.irAPagina).toHaveBeenCalledWith("/liga");
});

it("el alta por correo con un next de segmentos de punto que sale a otra web cae a /liga", async () => {
  window.history.replaceState(null, "", "/registrar?next=%2F.%2F%2Fevil.example");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  await montar();
  await rellenarYEnviar();
  expect(mocks.irAPagina).toHaveBeenCalledWith("/liga");
});

it("el alta por correo sin next mantiene /en/liga en ingles", async () => {
  mocks.idioma = "en";
  window.history.replaceState(null, "", "/en/sign-up");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: null });
  await montar();
  await rellenarYEnviar();
  expect(mocks.irAPagina).toHaveBeenCalledWith("/en/liga");
});

it("pendiente de confirmar, Volver a entrar conserva el next interno", async () => {
  window.history.replaceState(null, "", "/registrar?next=%2Fcrear%3Festilo%3Ddividendo");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: new Error("confirmar") });
  await montar();
  await rellenarYEnviar();
  const enlace = [...host.querySelectorAll("a")].find(a => a.textContent === mensajes.auth_volver_entrar);
  expect(enlace?.getAttribute("href")).toBe("/entrar?next=%2Fcrear%3Festilo%3Ddividendo");
});

it("el alta por correo envia el destino interno para que el enlace lo conserve", async () => {
  window.history.replaceState(null, "", "/registrar?next=%2Fcrear%3Festilo%3Ddividendo");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: new Error("confirmar") });
  await montar();
  await rellenarYEnviar();
  expect(mocks.solicitarCorreo).toHaveBeenCalledWith("", expect.objectContaining({
    destino: "/crear?estilo=dividendo",
  }));
  const botonReenviar = [...host.querySelectorAll("button")].find(b => b.textContent === mensajes.auth_reenviar_confirmacion);
  await act(async () => botonReenviar!.click());
  expect(mocks.solicitarCorreo).toHaveBeenCalledWith("/reenviar", expect.objectContaining({
    destino: "/crear?estilo=dividendo",
  }));
});

it("el alta por correo con un next externo no envia destino", async () => {
  window.history.replaceState(null, "", "/registrar?next=https%3A%2F%2Fevil.example%2Fphish");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: new Error("confirmar") });
  await montar();
  await rellenarYEnviar();
  expect(mocks.solicitarCorreo.mock.calls[0][1]).not.toHaveProperty("destino");
});

it("el alta por correo sin next no envia destino", async () => {
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: new Error("confirmar") });
  await montar();
  await rellenarYEnviar();
  expect(mocks.solicitarCorreo.mock.calls[0][1]).not.toHaveProperty("destino");
});

it("pendiente de confirmar, un next externo no se conserva en Volver a entrar", async () => {
  window.history.replaceState(null, "", "/registrar?next=https%3A%2F%2Fevil.example%2Fphish");
  altaPreparada();
  mocks.signInWithPassword.mockResolvedValue({ error: new Error("confirmar") });
  await montar();
  await rellenarYEnviar();
  const enlace = [...host.querySelectorAll("a")].find(a => a.textContent === mensajes.auth_volver_entrar);
  expect(enlace?.getAttribute("href")).toBe("/entrar");
});
