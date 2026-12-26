// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { cliente, refrescarYo, destino } = vi.hoisted(() => {
  const mfa = {
    getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: "aal1" } })),
    listFactors: vi.fn(async (): Promise<unknown> => ({
      data: {
        totp: [],
        all: [{ id: "pendiente", status: "unverified" }],
      },
    })),
    unenroll: vi.fn(async () => ({ error: null })),
    enroll: vi.fn(async (): Promise<unknown> => ({
      data: {
        id: "nuevo",
        totp: {
          qr_code: "data:image/png;base64,AA==",
          secret: "JBSWY3DPEHPK3PXP",
          uri: "otpauth://totp/Vennett?secret=JBSWY3DPEHPK3PXP",
        },
      },
      error: null,
    })),
    challengeAndVerify: vi.fn(async (): Promise<unknown> => ({ error: null })),
  };
  const crear = () => ({
    auth: {
      getSession: vi.fn(async () => ({ data: { session: {} } })),
      refreshSession: vi.fn(async () => ({})),
      mfa,
    },
  });
  return { cliente: { crear, sb: crear(), mfa }, refrescarYo: vi.fn(), destino: { valor: "/liga" } };
});
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => cliente.sb,
  destinoSeguro: () => destino.valor,
  codificarDestino: (next: string | null) => next,
}));
vi.mock("next-intl", async (importOriginal) => {
  const cuenta = (await import("@vennett/textos/messages/es/account.json")).default as Record<string, string>;
  const auth = (await import("@vennett/textos/messages/es/auth.json")).default as Record<string, string>;
  const app = (await import("@vennett/textos/messages/es/app.json")).default as Record<string, string>;
  const appCuenta = (await import("@vennett/textos/messages/es/appCuenta.json")).default as Record<string, string>;
  const textos = { ...auth, ...cuenta, ...app, ...appCuenta };
  return {
    ...(await importOriginal<object>()),
    useTranslations: () => (clave: string, vars?: Record<string, unknown>) =>
      (textos[clave] ?? clave).replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k] ?? "")),
    useLocale: () => "es",
  };
});
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => ({ yo: {}, refrescarYo }) }));
vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
import { VerificacionCuenta } from "./VerificacionCuenta";
import { desmontarCuenta, montarEnCuenta, navFalsa } from "./pruebas";

const escribirPortapapeles = vi.fn();
let movil = false;

beforeEach(() => {
  movil = false;
  destino.valor = "/liga";
  window.history.replaceState(null, "", "/cuenta/verificacion");
  window.matchMedia = ((q: string) => ({
    matches: movil && q === "(pointer: coarse)",
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(navigator, "clipboard", { value: { writeText: escribirPortapapeles }, configurable: true });
  cliente.sb = cliente.crear();
});
afterEach(() => {
  desmontarCuenta();
  vi.clearAllMocks();
  cliente.mfa.getAuthenticatorAssuranceLevel.mockImplementation(async () => ({ data: { currentLevel: "aal1" } }));
});

async function montar(nav = navFalsa()) {
  let r!: ReturnType<typeof montarEnCuenta>;
  await act(async () => {
    r = montarEnCuenta(createElement(VerificacionCuenta), nav);
  });
  return r;
}
const campoCodigo = (el: HTMLElement) => el.querySelector<HTMLInputElement>(".cu-codigo-app input")!;
const botonVerificar = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>("button.cu-btn-app")].find(
    (b) => b.textContent === "Verificar" || b.textContent === "Comprobando…",
  )!;
const botonCopiar = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>("button.cu-btn-app.neutro")].find((b) =>
    b.textContent?.includes("Copiar"),
  )!;
async function escribirCodigo(el: HTMLElement, texto: string) {
  const input = campoCodigo(el);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, texto);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("da de alta una sola vez al repetir el efecto en StrictMode y reinicia al cambiar sb", async () => {
  let r!: ReturnType<typeof montarEnCuenta>;
  await act(async () => {
    r = montarEnCuenta(createElement(StrictMode, null, createElement(VerificacionCuenta)));
  });
  expect(cliente.sb.auth.getSession).toHaveBeenCalledOnce();
  expect(cliente.mfa.enroll).toHaveBeenCalledOnce();
  expect(cliente.mfa.unenroll).toHaveBeenCalledExactlyOnceWith({ factorId: "pendiente" });
  expect(cliente.mfa.enroll).toHaveBeenCalledWith({
    factorType: "totp",
    friendlyName: expect.stringMatching(/^Vennett [\da-f-]{36}$/),
  });
  expect(r.el.querySelector(".cu-secreto-app")?.textContent).toBe("JBSW Y3DP EHPK 3PXP");
  expect(r.el.querySelector('[role="alert"]')).toBeNull();
});

it("con un factor TOTP existente pide el código y no da de alta", async () => {
  cliente.mfa.listFactors.mockResolvedValueOnce({ data: { totp: [{ id: "f1" }], all: [] } });
  const { el } = await montar();
  expect(cliente.mfa.enroll).not.toHaveBeenCalled();
  expect(el.textContent).toContain("Escribe el código que marca ahora tu app");
  expect(el.querySelector(".cu-qr-caja")).toBeNull();
  expect(campoCodigo(el)).not.toBeNull();
});

it("si falla preparar el alta, sale en alerta roja", async () => {
  cliente.mfa.enroll.mockResolvedValueOnce({ data: null, error: { message: "x" } });
  const { el } = await montar();
  const pie = el.querySelector('.cu-error[role="alert"]');
  expect(pie?.textContent).toContain("No se pudo preparar la verificación");
});

it("en escritorio sale el QR y no el enlace a la app", async () => {
  const { el } = await montar();
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
  expect(el.querySelector('a[href^="otpauth://"]')).toBeNull();
});

it("en móvil sale Abrir en mi app con el enlace otpauth y el QR solo al pedirlo", async () => {
  movil = true;
  const { el } = await montar();
  const enlace = el.querySelector<HTMLAnchorElement>('a[href^="otpauth://"]')!;
  expect(enlace.textContent).toBe("Abrir en mi app de códigos");
  expect(enlace.getAttribute("href")).toBe("otpauth://totp/Vennett?secret=JBSWY3DPEHPK3PXP");
  expect(el.querySelector(".cu-qr-caja")).toBeNull();
  const ver = el.querySelector<HTMLButtonElement>("button.cu-enlace-app")!;
  expect(ver.textContent).toBe("Ver código QR y clave manual");
  await act(async () => {
    ver.click();
  });
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
  expect(el.textContent).toContain("Ocultar código QR");
});

it("copiar manda el secreto sin espacios al portapapeles y avisa", async () => {
  const { el, nav } = await montar();
  await act(async () => {
    botonCopiar(el).click();
  });
  expect(escribirPortapapeles).toHaveBeenCalledExactlyOnceWith("JBSWY3DPEHPK3PXP");
  expect(nav.avisar).toHaveBeenCalledWith("Clave copiada");
});

it("el botón se activa con seis cifras y limpia caracteres no numéricos", async () => {
  const { el } = await montar();
  expect(botonVerificar(el).disabled).toBe(true);
  await escribirCodigo(el, "12 34 56");
  expect(campoCodigo(el).value).toBe("123456");
  expect(botonVerificar(el).disabled).toBe(false);
  expect(campoCodigo(el).autocomplete).toBe("one-time-code");
});

it("un código bueno refresca la sesión, avisa y muestra Verificación activada", async () => {
  const { el, nav } = await montar();
  await escribirCodigo(el, "123456");
  await act(async () => {
    botonVerificar(el).click();
  });
  expect(cliente.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: "nuevo", code: "123456" });
  expect(cliente.sb.auth.refreshSession).toHaveBeenCalledOnce();
  expect(nav.avisar).toHaveBeenCalledWith("Verificación activada");
  expect(refrescarYo).toHaveBeenCalledOnce();
  expect(el.textContent).toContain("Verificación activada");
  expect(el.textContent).toContain("Te pediremos un código al entrar.");
});

it("un código malo muestra alerta, borra el campo y devuelve el foco", async () => {
  cliente.mfa.challengeAndVerify.mockResolvedValueOnce({ error: { message: "mal" } });
  const { el, nav } = await montar();
  await escribirCodigo(el, "000000");
  await act(async () => {
    botonVerificar(el).click();
  });
  expect(el.querySelector(".cu-codigo-app.mal")).not.toBeNull();
  expect(el.querySelector('.cu-error[role="alert"]')?.textContent).toContain("Ese código no vale");
  expect(campoCodigo(el).value).toBe("");
  expect(document.activeElement).toBe(campoCodigo(el));
  expect(nav.avisar).not.toHaveBeenCalled();
  expect(cliente.sb.auth.refreshSession).not.toHaveBeenCalled();
});

it("si la sesión ya es aal2 sale hecho sin avisar; Seguir solo con next y en modo página", async () => {
  cliente.mfa.getAuthenticatorAssuranceLevel.mockImplementation(async () => ({ data: { currentLevel: "aal2" } }));
  const primera = await montar();
  const { nav } = primera;
  let el = primera.el;
  expect(el.textContent).toContain("Verificación activada");
  expect(el.querySelector("a.cu-btn-app")).toBeNull();
  expect(nav.avisar).not.toHaveBeenCalled();
  expect(cliente.mfa.enroll).not.toHaveBeenCalled();
  desmontarCuenta();

  window.history.replaceState(null, "", "/cuenta/verificacion?next=%2Fadmin");
  destino.valor = "/admin";
  cliente.sb = cliente.crear();
  ({ el } = await montar());
  expect(el.querySelector<HTMLAnchorElement>("a.cu-btn-app")?.getAttribute("href")).toBe("/admin");
  desmontarCuenta();

  cliente.sb = cliente.crear();
  ({ el } = await montar(navFalsa({ modo: "hoja" })));
  expect(el.querySelector("a.cu-btn-app")).toBeNull();
});
