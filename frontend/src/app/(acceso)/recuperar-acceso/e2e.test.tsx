// @vitest-environment jsdom
// Recorrido completo del enlace del correo de recuperación con los componentes reales
// (proveedor de sesión, página del enlace, entrar y cuenta) y solo la red falsa:
// fuera de sesión -> enlace -> contraseña -> recuperación -> método nuevo -> dentro.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import commonEs from "@vennett/textos/messages/es/common.json";
import leagueEs from "@vennett/textos/messages/es/league.json";
import authEs from "@vennett/textos/messages/es/auth.json";
import accountEs from "@vennett/textos/messages/es/account.json";
import commonEn from "@vennett/textos/messages/en/common.json";
import leagueEn from "@vennett/textos/messages/en/league.json";
import authEn from "@vennett/textos/messages/en/auth.json";
import accountEn from "@vennett/textos/messages/en/account.json";
import appEs from "@vennett/textos/messages/es/app.json";
import appCuentaEs from "@vennett/textos/messages/es/appCuenta.json";
import appEn from "@vennett/textos/messages/en/app.json";
import appCuentaEn from "@vennett/textos/messages/en/appCuenta.json";
import { rutaEnIdioma } from "@/i18n/rutas";
import { SesionProvider } from "../../(liga)/_sesion/SesionContext";
import Entrar from "../../(liga)/entrar/page";
import { PaginaCuenta } from "../../(liga)/cuenta/PaginaCuenta";
import RecuperarAcceso from "./page";

const mensajesEs = { ...commonEs, ...leagueEs, ...authEs, ...accountEs, ...appEs, ...appCuentaEs };
const mensajesEn = { ...commonEn, ...leagueEn, ...authEn, ...accountEn, ...appEn, ...appCuentaEn };
const todosLosMensajes = { es: mensajesEs, en: mensajesEn } as const;
type Idioma = keyof typeof todosLosMensajes;

const control = vi.hoisted(() => ({
  idioma: "es" as Idioma,
  sesion: null as { user: { id: string; email: string } } | null,
  nivel: { currentLevel: "aal1", nextLevel: "aal2" },
  factores: [] as { id: string; status: string; friendly_name: string | null; created_at: string | null }[],
  oyente: null as ((evento: string, sesion: unknown) => void) | null,
}));

const clienteFalso = vi.hoisted(() => {
  const usuario = { id: "u1", email: "persona@example.com" };
  return {
    auth: {
      getSession: async () => ({ data: { session: control.sesion } }),
      onAuthStateChange: (cb: (evento: string, sesion: unknown) => void) => {
        control.oyente = cb;
        return { data: { subscription: { unsubscribe: () => { control.oyente = null; } } } };
      },
      signOut: async () => { control.sesion = null; return { error: null }; },
      signInWithPassword: vi.fn(async () => {
        control.sesion = { user: usuario };
        return { data: { user: usuario }, error: null };
      }),
      refreshSession: async () => ({ data: { session: control.sesion }, error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: control.nivel }),
        listFactors: async () => ({
          data: {
            all: control.factores,
            totp: control.factores.filter((f) => f.status === "verified"),
          },
          error: null,
        }),
        enroll: vi.fn(async () => ({
          data: {
            id: "nuevo1",
            totp: {
              qr_code: "data:image/png;base64,qr",
              secret: "JBSWY3DPEHPK3PXP",
              uri: "otpauth://totp/Vennett?secret=JBSWY3DPEHPK3PXP",
            },
          },
          error: null,
        })),
        challengeAndVerify: vi.fn(async () => {
          control.factores = [{
            id: "nuevo1", status: "verified", friendly_name: "Móvil",
            created_at: new Date().toISOString(),
          }];
          control.nivel = { currentLevel: "aal2", nextLevel: "aal2" };
          return { data: {}, error: null };
        }),
        unenroll: vi.fn(async () => ({ error: null })),
      },
    },
  };
});

vi.mock("@/lib/liga/supabase", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/supabase")>();
  return {
    ...real,
    useSupabase: () => clienteFalso,
    supabase: () => clienteFalso,
    tokenSesion: async () => ({ token: "tok", uid: "u1" }),
  };
});

vi.mock("@/lib/liga/api", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/liga/api")>();
  return {
    ...real,
    ejecutarRecuperacion: vi.fn(async () => ({ estado: "ok" as const })),
    cancelarRecuperacion: vi.fn(async () => ({ estado: "ok" as const })),
    solicitarRecuperacion: vi.fn(async () => ({ estado: "enviado" as const })),
    entrarConAlias: vi.fn(async () => null),
    misEstrategias: vi.fn(async () => []),
    getYo: vi.fn(async () => ({
      pendiente: false, alias: "mia", plan: "gratis", puede_crear_liga: true,
      roles: ["usuario"], admin: false, aal2: false,
    })),
  };
});

const nav = vi.hoisted(() => ({ irAPagina: vi.fn() }));
vi.mock("@/lib/navegar", () => ({ irAPagina: nav.irAPagina }));

vi.mock("@/app/(liga)/_ui/Bienvenida", () => ({ Bienvenida: () => null, esperarBienvenida: async () => {} }));

vi.mock("next-intl", async (importOriginal) => {
  const real = await importOriginal<typeof import("next-intl")>();
  return {
    ...real,
    useLocale: () => control.idioma,
    useTranslations: () => (clave: string, params?: Record<string, unknown>) => {
      const plantilla = todosLosMensajes[control.idioma][clave as keyof typeof mensajesEs] ?? clave;
      return Object.entries(params ?? {}).reduce(
        (texto, [nombre, valor]) => texto.replaceAll(`{${nombre}}`, String(valor)),
        String(plantilla),
      );
    },
  };
});

vi.mock("@/i18n/Provider", () => ({
  useLanguage: () => ({
    locale: control.idioma, changing: false, failure: false,
    selectLocale: vi.fn(), setAccount: vi.fn(),
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => window.location.pathname,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>{children}</a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));

vi.mock("@/components/Enlace", () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>{children}</a>
  ),
}));

vi.mock("@/components/Confirmar", () => ({
  useConfirmar: () => ({ confirmar: async () => true, dialogo: null }),
}));

vi.mock("@/components/TurnstileWidget", () => ({ default: () => null }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

async function vaciar() {
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

async function montar(elemento: React.ReactNode, idioma: Idioma) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <NextIntlClientProvider locale={idioma} messages={todosLosMensajes[idioma]}>
        <SesionProvider>{elemento}</SesionProvider>
      </NextIntlClientProvider>,
    );
  });
  await vaciar();
  return host;
}

async function desmontar() {
  await act(async () => { root?.unmount(); });
  root = null;
  host?.remove();
  host = null;
}

function txt(idioma: Idioma, clave: keyof typeof mensajesEs): string {
  return String(todosLosMensajes[idioma][clave]);
}

function botonConTexto(el: HTMLElement, texto: string): HTMLButtonElement {
  const boton = [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto);
  if (!boton) throw new Error(`sin botón con texto: ${texto}; pantalla: ${el.textContent?.slice(0, 400)}`);
  return boton as HTMLButtonElement;
}

async function rellenar(input: HTMLInputElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function entrarConClave(el: HTMLElement) {
  const inputs = el.querySelectorAll<HTMLInputElement>("input");
  await rellenar(inputs[0], "persona@example.com");
  await rellenar(inputs[1], "UnaClave!");
  await act(async () => {
    el.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await vaciar();
}

beforeEach(() => {
  window.matchMedia = (consulta: string) => ({
    matches: false, media: consulta,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    addListener: () => undefined, removeListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
  }) as MediaQueryList;
  vi.clearAllMocks();
  sessionStorage.clear();
  control.sesion = null;
  control.nivel = { currentLevel: "aal1", nextLevel: "aal2" };
  control.factores = [{
    id: "perdido", status: "verified", friendly_name: "Móvil", created_at: "2026-01-01T00:00:00.000Z",
  }];
});

afterEach(async () => {
  await desmontar();
  window.history.replaceState(null, "", "/");
});

async function recorridoCompleto(idioma: Idioma) {
  control.idioma = idioma;
  const mensajes = todosLosMensajes[idioma];
  const token = `tok-${idioma}`;
  const destinos: string[] = [];
  nav.irAPagina.mockImplementation((destino: string) => { destinos.push(destino); });

  // 1. Fuera de sesión, llega del correo «listo»: el token viene en el fragmento y se quita.
  window.history.replaceState(null, "", `/recuperar-acceso#token=${token}&accion=ejecutar`);
  let el = await montar(<RecuperarAcceso />, idioma);
  expect(window.location.hash).toBe("");
  expect(window.location.search).toBe("");
  expect(sessionStorage.getItem("vennett-enlace-recuperacion")).toContain(token);
  await act(async () => { botonConTexto(el, txt(idioma, "account_recuperacion_continuar_boton")).click(); });
  expect(nav.irAPagina).toHaveBeenCalledWith(rutaEnIdioma("/entrar", idioma));
  await desmontar();

  // 2. Pone la contraseña y entra directo a la página del enlace, sin pedir el código.
  window.history.replaceState(null, "", "/entrar");
  el = await montar(<Entrar />, idioma);
  await entrarConClave(el);
  expect(destinos.at(-1)).toBe(rutaEnIdioma("/recuperar-acceso", idioma));
  expect(rutaEnIdioma("/recuperar-acceso", idioma)).toBe("/recuperar-acceso");
  expect(el.textContent).not.toContain(txt(idioma, "auth_codigo_instrucciones"));
  expect(sessionStorage.getItem("vennett-enlace-recuperacion")).toContain(token);
  await desmontar();

  // 3. Ya dentro (aal1): seguir ejecuta la recuperación y el token guardado se borra.
  window.history.replaceState(null, "", "/recuperar-acceso");
  el = await montar(<RecuperarAcceso />, idioma);
  await act(async () => { botonConTexto(el, txt(idioma, "account_recuperacion_entrar_clave_boton")).click(); });
  await vaciar();
  const { ejecutarRecuperacion } = await import("@/lib/liga/api");
  expect(ejecutarRecuperacion).toHaveBeenCalledWith(token);
  expect(el.textContent).toContain(txt(idioma, "account_recuperacion_hecha"));
  expect(sessionStorage.getItem("vennett-enlace-recuperacion")).toBeNull();
  expect(destinos.join(" ")).not.toContain(token);
  await act(async () => { botonConTexto(el, txt(idioma, "account_recuperacion_hecha_boton")).click(); });
  expect(destinos.at(-1)).toBe(
    rutaEnIdioma(`/entrar?next=${encodeURIComponent("/cuenta/verificacion")}`, idioma));
  expect(decodeURIComponent(destinos.at(-1) as string)).toContain("/cuenta/verificacion");
  await desmontar();

  // 4. La recuperación cerró la sesión y quitó el factor perdido: entra otra vez sin código.
  control.sesion = null;
  control.factores = [];
  control.nivel = { currentLevel: "aal1", nextLevel: "aal1" };
  window.history.replaceState(null, "", `/entrar?next=${encodeURIComponent("/cuenta/verificacion")}`);
  el = await montar(<Entrar />, idioma);
  await entrarConClave(el);
  expect(destinos.at(-1)).toBe(rutaEnIdioma("/cuenta/verificacion", idioma));
  await desmontar();

  // 5. Dentro: activa un método nuevo (QR visible al abrir el alta, código) y queda activada.
  window.history.replaceState(null, "", "/cuenta/verificacion?next=/liga");
  el = await montar(<PaginaCuenta pantalla="verificacion" />, idioma);
  expect(el.textContent).toContain(txt(idioma, "account_verif_off_frase"));
  await act(async () => { botonConTexto(el, txt(idioma, "account_verif_activar")).click(); });
  await vaciar();
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
  await act(async () => { botonConTexto(el, txt(idioma, "app_cuenta_verif_ocultar_qr")).click(); });
  expect(el.querySelector(".cu-qr-caja")).toBeNull();
  await act(async () => { botonConTexto(el, txt(idioma, "app_cuenta_verif_ver_qr")).click(); });
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
  const campoCodigo = el.querySelector<HTMLInputElement>(".cu-codigo-app input")!;
  await rellenar(campoCodigo, "123456");
  await act(async () => { botonConTexto(el, txt(idioma, "account_verificar")).click(); });
  await vaciar();
  await vaciar();
  expect(el.textContent).toContain(txt(idioma, "account_verif_activada"));
  expect(mensajes).toBeTruthy();
}

describe("recuperación 2FA de principio a fin con componentes reales", () => {
  it("en español: enlace, contraseña, recuperación, método nuevo y dentro", { timeout: 20000 }, async () => {
    await recorridoCompleto("es");
  });

  it("en inglés: el mismo recorrido con la misma dirección /recuperar-acceso", { timeout: 20000 }, async () => {
    await recorridoCompleto("en");
  });
});
