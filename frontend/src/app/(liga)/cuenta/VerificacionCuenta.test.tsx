// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { cliente, refrescarYo, destino, confirmar, estadoLista } = vi.hoisted(() => {
  const datosIniciales = () => ({
    totp: [] as never[],
    all: [{ id: "pendiente", status: "unverified" }] as never[],
  });
  const lista = { datos: datosIniciales() };
  const mfa = {
    getAuthenticatorAssuranceLevel: vi.fn(async () => ({ data: { currentLevel: "aal1" } })),
    listFactors: vi.fn(async (): Promise<unknown> => ({ data: lista.datos })),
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
      refreshSession: vi.fn(async () => ({ data: { session: {} }, error: null })),
      mfa,
    },
  });
  return {
    cliente: { crear, sb: crear(), mfa },
    refrescarYo: vi.fn(),
    destino: { valor: "/liga" },
    confirmar: vi.fn(async () => true),
    estadoLista: { datos: lista.datos, inicial: datosIniciales, ref: lista },
  };
});
vi.mock("@/lib/liga/supabase", () => ({
  useSupabase: () => cliente.sb,
  destinoSeguro: () => destino.valor,
  codificarDestino: (next: string | null) => next,
}));
vi.mock("@/components/Confirmar", () => ({
  useConfirmar: () => ({ confirmar, dialogo: null }),
}));
vi.mock("next-intl", async (importOriginal) => {
  const cuenta = (await import("@vennett/textos/messages/es/account.json")).default as Record<string, string>;
  const auth = (await import("@vennett/textos/messages/es/auth.json")).default as Record<string, string>;
  const app = (await import("@vennett/textos/messages/es/app.json")).default as Record<string, string>;
  const appCuenta = (await import("@vennett/textos/messages/es/appCuenta.json")).default as Record<string, string>;
  const system = (await import("@vennett/textos/messages/es/system.json")).default as Record<string, string>;
  const textos = { ...auth, ...cuenta, ...app, ...appCuenta, ...system };
  return {
    ...(await importOriginal<object>()),
    useTranslations: () => (clave: string, vars?: Record<string, unknown>) =>
      (textos[clave] ?? clave).replace(/\{\w+\}/g, (m) => String(vars?.[m.slice(1, -1)] ?? m)),
    useLocale: () => "es",
  };
});
vi.mock("../_sesion/SesionContext", () => ({ useSesion: () => ({ yo: {}, refrescarYo }) }));
vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
import { VerificacionCuenta } from "./VerificacionCuenta";
import { desmontarCuenta, montarEnCuenta, navFalsa } from "./pruebas";

const escribirPortapapeles = vi.fn();
let movil = false;

const factor = (id: string, nombre: string | null, creado: string | null) => ({
  id, status: "verified", friendly_name: nombre, created_at: creado,
});

beforeEach(() => {
  movil = false;
  destino.valor = "/liga";
  estadoLista.ref.datos = estadoLista.inicial();
  window.history.replaceState(null, "", "/cuenta/verificacion");
  window.matchMedia = ((q: string) => ({
    matches: movil && q === "(pointer: coarse)",
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(navigator, "clipboard", { value: { writeText: escribirPortapapeles }, configurable: true });
  cliente.sb = cliente.crear();
  cliente.mfa.unenroll.mockImplementation(async () => ({ error: null }));
  cliente.mfa.enroll.mockImplementation(async () => ({
    data: {
      id: "nuevo",
      totp: {
        qr_code: "data:image/png;base64,AA==",
        secret: "JBSWY3DPEHPK3PXP",
        uri: "otpauth://totp/Vennett?secret=JBSWY3DPEHPK3PXP",
      },
    },
    error: null,
  }));
});
afterEach(() => {
  desmontarCuenta();
  vi.clearAllMocks();
  cliente.mfa.getAuthenticatorAssuranceLevel.mockImplementation(async () => ({ data: { currentLevel: "aal1" } }));
  cliente.mfa.listFactors.mockImplementation(async () => ({ data: estadoLista.ref.datos }));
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
  [...el.querySelectorAll<HTMLButtonElement>(".cu-secreto-app button")].find((b) =>
    b.textContent?.includes("Copiar"),
  )!;
const botonConTexto = (el: HTMLElement, texto: string) =>
  [...el.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === texto)!;

async function activar(el: HTMLElement) {
  await act(async () => {
    botonConTexto(el, "Activar la verificación").click();
  });
}

async function escribirCodigo(el: HTMLElement, texto: string) {
  const input = campoCodigo(el);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, texto);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function escribirNombre(el: HTMLElement, texto: string) {
  const input = el.querySelector<HTMLInputElement>(".cu-campo-app input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, texto);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new Event("focusout", { bubbles: true }));
  });
}

it("sin método no da de alta hasta pulsar Activar; el resto en StrictMode solo limpia una vez", async () => {
  let r!: ReturnType<typeof montarEnCuenta>;
  await act(async () => {
    r = montarEnCuenta(createElement(StrictMode, null, createElement(VerificacionCuenta)));
  });
  const el = r.el;
  expect(cliente.sb.auth.getSession).toHaveBeenCalledOnce();
  expect(cliente.mfa.unenroll).toHaveBeenCalledExactlyOnceWith({ factorId: "pendiente" });
  expect(cliente.mfa.enroll).not.toHaveBeenCalled();
  expect(el.textContent).toContain("Un código de tu app además de tu contraseña.");
  await activar(el);
  expect(cliente.mfa.enroll).toHaveBeenCalledExactlyOnceWith({ factorType: "totp", friendlyName: "Móvil" });
  expect(el.querySelector(".cu-secreto-app code")?.textContent).toBe("JBSW Y3DP EHPK 3PXP");
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
  await act(async () => { el.querySelector<HTMLButtonElement>("button.cu-enlace-app")!.click(); });
  expect(el.querySelector(".cu-secreto-app")).toBeNull();
  expect(el.querySelector('[role="alert"]')).toBeNull();
});

it("con un factor TOTP existente pide el código y no da de alta", async () => {
  estadoLista.ref.datos = { totp: [factor("f1", "Móvil", null)], all: [factor("f1", "Móvil", null)] } as never;
  const { el } = await montar();
  expect(cliente.mfa.enroll).not.toHaveBeenCalled();
  expect(el.textContent).toContain("Escribe el código que marca ahora tu app");
  expect(el.querySelector(".cu-qr-caja")).toBeNull();
  expect(campoCodigo(el)).not.toBeNull();
});

it("si falla preparar el alta, sale en alerta roja", async () => {
  cliente.mfa.enroll.mockResolvedValueOnce({ data: null, error: { message: "x" } });
  const { el } = await montar();
  await activar(el);
  const pie = el.querySelector('.cu-error[role="alert"]');
  expect(pie?.textContent).toContain("No se pudo preparar la verificación");
});

it("en escritorio el QR se ve al abrir el alta y se oculta al pedirlo, como en la maqueta", async () => {
  const { el } = await montar();
  await activar(el);
  const enlace = el.querySelector<HTMLAnchorElement>('a[href^="otpauth://"]')!;
  expect(enlace.textContent).toBe("Abrir en mi app de códigos");
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
  const ver = el.querySelector<HTMLButtonElement>("button.cu-enlace-app")!;
  expect(ver.textContent).toBe("Ocultar código QR");
  await act(async () => { ver.click(); });
  expect(el.querySelector(".cu-qr-caja")).toBeNull();
  expect(ver.textContent).toBe("Ver código QR y clave manual");
});

it("en móvil sale Abrir en mi app con el enlace otpauth y el QR visible al abrir el alta", async () => {
  movil = true;
  const { el } = await montar();
  await activar(el);
  const enlace = el.querySelector<HTMLAnchorElement>('a[href^="otpauth://"]')!;
  expect(enlace.textContent).toBe("Abrir en mi app de códigos");
  expect(enlace.getAttribute("href")).toBe("otpauth://totp/Vennett?secret=JBSWY3DPEHPK3PXP");
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
  const ver = el.querySelector<HTMLButtonElement>("button.cu-enlace-app")!;
  expect(ver.textContent).toBe("Ocultar código QR");
  await act(async () => {
    ver.click();
  });
  expect(el.querySelector(".cu-qr-caja")).toBeNull();
  expect(el.textContent).toContain("Ver código QR y clave manual");
});

it("copiar manda el secreto sin espacios al portapapeles y avisa", async () => {
  const { el, nav } = await montar();
  await activar(el);
  await act(async () => {
    botonCopiar(el).click();
  });
  expect(escribirPortapapeles).toHaveBeenCalledExactlyOnceWith("JBSWY3DPEHPK3PXP");
  expect(nav.avisar).toHaveBeenCalledWith("Clave copiada");
});

it("el botón se activa con seis cifras y limpia caracteres no numéricos", async () => {
  const { el } = await montar();
  await activar(el);
  expect(botonVerificar(el).disabled).toBe(true);
  await escribirCodigo(el, "12 34 56");
  expect(campoCodigo(el).value).toBe("123456");
  expect(botonVerificar(el).disabled).toBe(false);
  expect(campoCodigo(el).autocomplete).toBe("one-time-code");
});

it("un código bueno refresca la sesión, avisa y muestra Verificación activada", async () => {
  cliente.mfa.getAuthenticatorAssuranceLevel
    .mockResolvedValueOnce({ data: { currentLevel: "aal1" } })
    .mockResolvedValue({ data: { currentLevel: "aal2" } });
  cliente.mfa.listFactors.mockImplementation(async () => {
    const hayAlta = cliente.mfa.enroll.mock.calls.length > 0;
    return hayAlta
      ? { data: { totp: [factor("nuevo", "Móvil", null)], all: [factor("nuevo", "Móvil", null)] } }
      : { data: estadoLista.ref.datos };
  });
  const { el, nav } = await montar();
  await activar(el);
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
  await activar(el);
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
  estadoLista.ref.datos = {
    totp: [factor("f1", "Móvil", null)],
    all: [factor("f1", "Móvil", null)],
  } as never;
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

const hoyIso = new Date().toISOString();
const dosMetodos = () => ({
  totp: [factor("f1", "Móvil", hoyIso), factor("f2", "Gestor de claves", "2026-12-01T10:00:00.000Z")],
  all: [factor("f1", "Móvil", hoyIso), factor("f2", "Gestor de claves", "2026-12-01T10:00:00.000Z")],
});

function enAal2Con(datos: unknown) {
  cliente.mfa.getAuthenticatorAssuranceLevel.mockImplementation(async () => ({ data: { currentLevel: "aal2" } }));
  estadoLista.ref.datos = datos as never;
}

it("hecho con dos métodos: nombres y fechas, Quitar por fila y las dos acciones", async () => {
  enAal2Con(dosMetodos());
  const { el } = await montar();
  expect(el.textContent).toContain("Móvil");
  // En la verificación la fecha lleva el «Añadido» de la maqueta («Añadido hoy» / «Añadido el …»).
  expect(el.textContent).toContain("Añadido hoy");
  expect(el.textContent).toContain("Añadido el");
  expect(el.textContent).toContain("Gestor de claves");
  expect([...el.querySelectorAll("button")].filter((b) => b.textContent === "Quitar")).toHaveLength(2);
  expect(botonConTexto(el, "Añadir método de respaldo")).toBeTruthy();
  expect(botonConTexto(el, "Quitar verificación en dos pasos")).toBeTruthy();
});

it("hecho con un método: su fila no lleva Quitar; solo se apaga entero", async () => {
  enAal2Con({ totp: [factor("f1", "Móvil", hoyIso)], all: [factor("f1", "Móvil", hoyIso)] });
  const { el } = await montar();
  expect([...el.querySelectorAll("button")].filter((b) => b.textContent === "Quitar")).toHaveLength(0);
  expect(botonConTexto(el, "Quitar verificación en dos pasos")).toBeTruthy();
});

it("quitar un método confirma, desinscribe, refresca y la lista queda con el otro", async () => {
  enAal2Con(dosMetodos());
  cliente.mfa.unenroll.mockImplementation((async ({ factorId }: { factorId: string }) => {
    const datos = estadoLista.ref.datos as unknown as { all: unknown[]; totp: unknown[] };
    datos.all = datos.all.filter((f) => (f as { id: string }).id !== factorId);
    datos.totp = datos.all;
    return { error: null };
  }) as never);
  const { el, nav } = await montar();
  const quitarGestor = [...el.querySelectorAll<HTMLButtonElement>("button")]
    .find((b) => b.textContent === "Quitar")!;
  // El primero de la lista es Móvil; el segundo, Gestor de claves.
  const todos = [...el.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === "Quitar");
  await act(async () => { todos[1].click(); });
  expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({
    titulo: "¿Quitar este método?",
    texto: "Gestor de claves dejará de servir para entrar.",
  }));
  expect(cliente.mfa.unenroll).toHaveBeenCalledWith({ factorId: "f2" });
  expect(cliente.sb.auth.refreshSession).toHaveBeenCalled();
  expect(nav.avisar).toHaveBeenCalledWith("Método quitado");
  expect(el.textContent).toContain("Móvil");
  expect(el.textContent).not.toContain("Gestor de claves");
  expect([...el.querySelectorAll("button")].filter((b) => b.textContent === "Quitar")).toHaveLength(0);
  void quitarGestor;
});

it("apagarlo entero a medias enseña el estado real que queda, con alerta", async () => {
  enAal2Con(dosMetodos());
  let llamadas = 0;
  cliente.mfa.unenroll.mockImplementation((async ({ factorId }: { factorId: string }) => {
    llamadas++;
    if (llamadas === 2) return { error: { message: "fallo" } };
    const datos = estadoLista.ref.datos as unknown as { all: unknown[]; totp: unknown[] };
    datos.all = datos.all.filter((f) => (f as { id: string }).id !== factorId);
    datos.totp = datos.all;
    return { error: null };
  }) as never);
  const { el, nav } = await montar();
  await act(async () => { botonConTexto(el, "Quitar verificación en dos pasos").click(); });
  expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({
    titulo: "¿Quitar la verificación en dos pasos?",
    texto: "¿Quitarla? Tu cuenta quedará solo con la contraseña.",
    aceptar: "Quitar",
    peligro: true,
  }));
  expect(el.querySelector('.cu-error[role="alert"]')?.textContent).toContain("No se pudo completar");
  expect(el.textContent).toContain("Gestor de claves");
  expect(el.textContent).not.toContain("Móvil");
  expect(nav.avisar).not.toHaveBeenCalledWith("Verificación quitada");
});

it("un nombre repetido en el alta de respaldo avisa y no crea nada nuevo", async () => {
  enAal2Con({ totp: [factor("f1", "Móvil", hoyIso)], all: [factor("f1", "Móvil", hoyIso)] });
  const { el } = await montar();
  await act(async () => { botonConTexto(el, "Añadir método de respaldo").click(); });
  expect(cliente.mfa.enroll).toHaveBeenCalledWith({ factorType: "totp", friendlyName: "Método 2" });
  const enrolls = cliente.mfa.enroll.mock.calls.length;
  await escribirNombre(el, "  móvil  ");
  expect(el.querySelector('.cu-error[role="alert"]')?.textContent)
    .toContain("Ya tienes un método con ese nombre.");
  expect(cliente.mfa.enroll).toHaveBeenCalledTimes(enrolls);
  expect(cliente.mfa.unenroll).not.toHaveBeenCalled();
  expect(el.querySelector(".cu-qr-caja img")).not.toBeNull();
});

it("cambiar el nombre en el alta lo rehace con el nombre nuevo (recortado)", async () => {
  enAal2Con({ totp: [factor("f1", "Móvil", hoyIso)], all: [factor("f1", "Móvil", hoyIso)] });
  const { el } = await montar();
  await act(async () => { botonConTexto(el, "Añadir método de respaldo").click(); });
  await escribirNombre(el, "  Llave del trabajo  ");
  expect(cliente.mfa.unenroll).toHaveBeenCalledWith({ factorId: "nuevo" });
  expect(cliente.mfa.enroll).toHaveBeenLastCalledWith({ factorType: "totp", friendlyName: "Llave del trabajo" });
  expect(el.querySelector<HTMLInputElement>(".cu-campo-app input")?.value).toBe("Llave del trabajo");
});

it("si el alta nueva falla tras borrar la anterior por renombrar, enseña el estado real y deja empezar otra vez", async () => {
  enAal2Con({ totp: [factor("f1", "Móvil", hoyIso)], all: [factor("f1", "Móvil", hoyIso)] });
  const { el } = await montar();
  await act(async () => { botonConTexto(el, "Añadir método de respaldo").click(); });
  // La nueva inscripción tras el unenroll falla: el factorId anterior ya no existe.
  cliente.mfa.enroll.mockResolvedValueOnce({ data: null, error: { message: "red" } });
  await escribirNombre(el, "Llave del trabajo");
  expect(cliente.mfa.unenroll).toHaveBeenCalledWith({ factorId: "nuevo" });
  // Estado real releído: sigue el método verificado y se puede añadir otro respaldo.
  expect(el.querySelector('.cu-error[role="alert"]')?.textContent).toContain("No se pudo preparar la verificación");
  expect(el.textContent).toContain("Móvil");
  expect(botonConTexto(el, "Añadir método de respaldo")).toBeTruthy();
  // Sin el QR muerto del alta anterior: nada de verificar contra un factor borrado.
  expect(el.querySelector(".cu-campo-app input")).toBeNull();
  expect(el.querySelector(".cu-qr-caja img")).toBeNull();
});

it("si leer los métodos falla al cargar sale error con reintentar, nunca el alta ni el apagado inventado", async () => {
  cliente.mfa.listFactors.mockResolvedValueOnce({ data: null, error: { message: "red" } });
  const { el } = await montar();
  expect(el.textContent).toContain("No se pudo preparar la verificación");
  expect(botonConTexto(el, "Activar la verificación")).toBeUndefined();
  expect(botonConTexto(el, "Verificación activada")).toBeUndefined();
  await act(async () => { botonConTexto(el, "Reintentar").click(); });
  expect(botonConTexto(el, "Activar la verificación")).toBeTruthy();
});

it("si la relectura tras quitar falla sale error con reintentar, no el estado viejo ni el apagado", async () => {
  enAal2Con(dosMetodos());
  cliente.mfa.unenroll.mockImplementation((async ({ factorId }: { factorId: string }) => {
    const datos = estadoLista.ref.datos as unknown as { all: unknown[]; totp: unknown[] };
    datos.all = datos.all.filter((f) => (f as { id: string }).id !== factorId);
    datos.totp = datos.all;
    return { error: null };
  }) as never);
  let lecturas = 0;
  cliente.mfa.listFactors.mockImplementation((async () => {
    lecturas++;
    if (lecturas === 2) return { data: null, error: { message: "red" } };
    return { data: estadoLista.ref.datos };
  }) as never);
  const { el } = await montar();
  const todos = [...el.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === "Quitar");
  await act(async () => { todos[1].click(); });
  expect(el.textContent).toContain("No se pudo preparar la verificación");
  expect(el.textContent).not.toContain("Verificación activada");
  expect([...el.querySelectorAll("button")].filter((b) => b.textContent === "Quitar")).toHaveLength(0);
  await act(async () => { botonConTexto(el, "Reintentar").click(); });
  expect(el.textContent).toContain("Verificación activada");
  expect(el.textContent).toContain("Móvil");
  expect(el.textContent).not.toContain("Gestor de claves");
});

it("los botones Quitar de cada fila llevan el nombre del método en su nombre accesible", async () => {
  enAal2Con(dosMetodos());
  const { el } = await montar();
  const etiquetas = [...el.querySelectorAll<HTMLButtonElement>("button")]
    .filter((b) => b.textContent === "Quitar")
    .map((b) => b.getAttribute("aria-label"));
  expect(etiquetas).toEqual([
    expect.stringContaining("Móvil"),
    expect.stringContaining("Gestor de claves"),
  ]);
});
