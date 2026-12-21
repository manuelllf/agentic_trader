// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Yo } from "@/lib/liga/api";

const { cerrarSesion, selectLocale, idioma, planes, exportar, push, asistentes, listGrants, sb } = vi.hoisted(() => ({
  cerrarSesion: vi.fn().mockResolvedValue(undefined),
  selectLocale: vi.fn(),
  idioma: { locale: "es", changing: false, failure: false },
  planes: { visibles: false },
  exportar: vi.fn(),
  push: { estado: "apagado" },
  asistentes: { habilitado: false },
  listGrants: vi.fn(),
  sb: { current: null as unknown },
}));
vi.mock("next-intl", async (importOriginal) => {
  const cuenta = (await import("@vennett/textos/messages/es/account.json")).default;
  const comun = (await import("@vennett/textos/messages/es/common.json")).default;
  const planesEs = (await import("@vennett/textos/messages/es/planes.json")).default;
  const appEs = (await import("@vennett/textos/messages/es/app.json")).default;
  const appCuentaEs = (await import("@vennett/textos/messages/es/appCuenta.json")).default;
  const appBaseEs = (await import("@vennett/textos/messages/es/appBase.json")).default;
  const es: Record<string, string> = { ...cuenta, ...comun, ...planesEs, ...appEs, ...appCuentaEs, ...appBaseEs };
  return {
    ...(await importOriginal<object>()),
    useLocale: () => "es",
    useTranslations: () => (key: string, values?: Record<string, string>) =>
      (es[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? `{${name}}`),
  };
});
vi.mock("next/link", () => ({ default: (props: ComponentProps<"a">) => createElement("a", props) }));
vi.mock("@/i18n/Provider", () => ({
  useLanguage: () => ({ ...idioma, selectLocale }),
}));
vi.mock("@/lib/liga/planes", () => ({
  get PLANES_VISIBLES() {
    return planes.visibles;
  },
}));
vi.mock("@/lib/liga/cuenta", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  exportarMisDatos: (...args: unknown[]) => exportar(...args),
}));
vi.mock("../_sesion/SesionContext", () => ({ useSesion: vi.fn() }));
vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
vi.mock("./usePushDispositivo", () => ({ usePushDispositivo: () => push }));
vi.mock("@/lib/liga/supabase", () => ({ useSupabase: () => sb.current }));
vi.mock("./asistentes/habilitado", () => ({ asistentesMcpHabilitado: () => asistentes.habilitado }));
import { useSesion } from "../_sesion/SesionContext";
import { invalidar } from "@/lib/liga/cache";
import { PanelCuenta } from "./PanelCuenta";
import { desmontarCuenta, montarEnCuenta, navFalsa } from "./pruebas";

const gratis: Yo = {
  pendiente: false,
  alias: "ejemplo",
  plan: "gratis",
  puede_crear_liga: false,
  roles: ["usuario"],
  admin: false,
  aal2: false,
};
function montar(yo: Yo = gratis, nav = navFalsa()) {
  vi.mocked(useSesion).mockReturnValue({ yo, email: "manuel@gmail.com", refrescarYo: vi.fn(), cerrarSesion } as never);
  return montarEnCuenta(createElement(PanelCuenta), nav);
}
const boton = (el: HTMLElement, texto: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent?.includes(texto)) as HTMLButtonElement;
const clic = (b: Element) =>
  act(() => {
    b.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

beforeEach(() => {
  invalidar("oauth-grants");
  Object.assign(idioma, { locale: "es", changing: false, failure: false });
  Object.assign(push, { estado: "apagado" });
  planes.visibles = false;
  asistentes.habilitado = false;
  listGrants.mockReset();
  listGrants.mockResolvedValue({ data: [], error: null });
  sb.current = { auth: { oauth: { listGrants } } };
  exportar.mockReset();
  selectLocale.mockReset();
  cerrarSesion.mockClear();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(desmontarCuenta);

describe("PanelCuenta", () => {
  it("ordena las filas y sus textos igual que la app", () => {
    const { el } = montar();
    expect(el.querySelector("h1")?.textContent).toBe("Tu cuenta");
    const grupos = [...el.querySelectorAll("ul.cu-grupo")].map((g) =>
      [...g.querySelectorAll("li")].map((li) => li.querySelector("button, a")!.textContent),
    );
    expect(grupos).toEqual([
      ["Eejemplom•••••@gmail.com"],
      ["Verificación en dos pasos", "Contraseña"],
      ["AvisosDesactivados", "IdiomaEspañol"],
      ["Descargar mis datos", "Borrar mi cuenta"],
      ["Cómo funciona", "Aprender", "Estrategias de la casa", "Legal", "Enviar comentarios"],
      ["Web", "El blog", "El críptico del día"],
      ["Salir"],
    ]);
    expect([...el.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/como-funciona",
      "/aprender",
      "/estrategias",
      "/",
      "/blog",
      "/criptico",
    ]);
    expect(el.textContent).toContain("Tu nombre lo ve la liga. Tu correo, nadie.");
    expect(el.textContent).toContain("Vennett en la web");
    expect(el.textContent).not.toContain("manuel@gmail.com");
  });

  it("muestra Panel de control tras el pie solo para admins", () => {
    const { el } = montar({ ...gratis, admin: true, aal2: true });
    const grupos = [...el.querySelectorAll("ul.cu-grupo")].map((g) =>
      [...g.querySelectorAll("li")].map((li) => li.querySelector("button, a")!.textContent),
    );
    expect(grupos[1]).toEqual(["Panel de control"]);
    expect(el.querySelector('a[href="/admin"]')).not.toBeNull();
  });

  it("la fila de tú muestra alias, inicial y correo oculto, y va a nombre", () => {
    const { el, nav } = montar();
    const fila = el.querySelector<HTMLButtonElement>(".cu-yo")!;
    expect(fila.getAttribute("aria-label")).toBe("Nombre en la liga: ejemplo");
    expect(fila.querySelector(".cu-mono")?.textContent).toBe("E");
    expect(fila.querySelector("b")?.textContent).toBe("ejemplo");
    expect(fila.querySelector("small")?.textContent).toBe("m•••••@gmail.com");
    clic(fila);
    expect(nav.ir).toHaveBeenCalledWith("nombre");
  });

  it.each([false, true])("solo muestra Activada con aal2=%s", (aal2) => {
    const { el } = montar({ ...gratis, aal2 });
    expect(boton(el, "Verificación").querySelector(".valor")?.textContent).toBe(aal2 ? "Activada" : "");
  });

  it.each([
    ["cargando", false, ""],
    ["apagado", false, "Desactivados"],
    ["apagado", true, "Correo"],
    ["activo", false, "Solo push"],
    ["activo", true, "Push y correo"],
  ])("resume los avisos con push %s y correo=%s", (estado, avisos_correo, valor) => {
    push.estado = estado;
    const { el } = montar({ ...gratis, avisos_correo });
    expect(boton(el, "Avisos").querySelector(".valor")?.textContent).toBe(valor);
  });

  it("las filas que bajan van a su pantalla", () => {
    const { el, nav } = montar();
    for (const [texto, a] of [
      ["Verificación", "verificacion"],
      ["Contraseña", "clave"],
      ["Avisos", "avisos"],
      ["Borrar mi cuenta", "borrar"],
      ["Legal", "legal"],
    ]) {
      clic(boton(el, texto));
      expect(nav.ir).toHaveBeenLastCalledWith(a);
    }
  });

  it("Idioma abre una hoja de acciones, marca el actual y cambia a inglés", () => {
    const { el } = montar();
    const fila = boton(el, "Idioma");
    expect(el.querySelector("dialog.cu-hoja-acciones")).toBeNull();
    clic(fila);
    const hoja = el.querySelector("dialog.cu-hoja-acciones")!;
    expect(hoja).not.toBeNull();
    const items = [...hoja.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(items.map((b) => [b.lang, b.getAttribute("aria-checked"), b.textContent])).toEqual([
      ["es", "true", "Español"],
      ["en", "false", "English"],
    ]);
    clic(items[1]);
    expect(selectLocale).toHaveBeenCalledWith("en");
    expect(el.querySelector("dialog.cu-hoja-acciones")).toBeNull();
  });

  it("la hoja de idioma se cierra con Cancelar y con cancel", () => {
    const { el } = montar();
    clic(boton(el, "Idioma"));
    clic(el.querySelector(".cu-hoja-acc-cancelar")!);
    expect(el.querySelector("dialog.cu-hoja-acciones")).toBeNull();
    clic(boton(el, "Idioma"));
    act(() => {
      el.querySelector("dialog.cu-hoja-acciones")!.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    expect(el.querySelector("dialog.cu-hoja-acciones")).toBeNull();
  });

  it("desactiva el idioma mientras cambia y avisa si falla", () => {
    idioma.changing = true;
    idioma.failure = true;
    const { el } = montar();
    expect(boton(el, "Idioma").disabled).toBe(true);
    const aviso = el.querySelector('[role="alert"]')!;
    expect(aviso.textContent).toBe("No se pudo guardar el idioma. Prueba otra vez.");
    expect(aviso.classList.contains("mal")).toBe(true);
  });

  it("descargar llama a exportarMisDatos y avisa al terminar", async () => {
    exportar.mockResolvedValue({ texto: "{}" });
    const { el, nav } = montar();
    await act(async () => {
      clic(boton(el, "Descargar mis datos"));
    });
    expect(exportar).toHaveBeenCalledTimes(1);
    expect(nav.avisar).toHaveBeenCalledWith(expect.stringContaining("mis-datos-vennett.json"));
  });

  it("muestra Preparando mientras descarga y el error si falla", async () => {
    let fin!: (v: { error: string }) => void;
    exportar.mockReturnValue(
      new Promise((r) => {
        fin = r;
      }),
    );
    const { el } = montar();
    clic(boton(el, "Descargar mis datos"));
    const fila = boton(el, "Preparando…");
    expect(fila.disabled).toBe(true);
    await act(async () => {
      fin({ error: "Sin conexión" });
    });
    expect(boton(el, "Descargar mis datos").disabled).toBe(false);
    const aviso = el.querySelector('[role="alert"]')!;
    expect(aviso.textContent).toBe("Sin conexión");
    expect(aviso.classList.contains("mal")).toBe(true);
  });

  it("borrar es peligro", () => {
    const { el } = montar();
    expect(boton(el, "Borrar mi cuenta").classList.contains("peligro")).toBe(true);
    expect(el.querySelector(".cu-ico.peligro")).not.toBeNull();
  });

  it("salir cierra la hoja y la sesión", async () => {
    const { el, nav } = montar();
    await act(async () => {
      clic(boton(el, "Salir"));
    });
    expect(nav.cerrar).toHaveBeenCalledTimes(1);
    expect(cerrarSesion).toHaveBeenCalledTimes(1);
  });

  it("la fila de plan solo aparece con PLANES_VISIBLES", () => {
    expect(boton(montar().el, "Gratis")).toBeUndefined();
    desmontarCuenta();
    planes.visibles = true;
    const { el } = montar();
    const fila = boton(el, "Gratis");
    expect(fila.querySelector(".valor")?.textContent).toBe("Opciones para crear ligas");
  });

  it("oculta el bloque destacado de asistentes con el flag apagado y lo muestra bajo el perfil al activarlo", async () => {
    expect(montar().el.querySelector(".cu-asist-hero")).toBeNull();
    desmontarCuenta();
    asistentes.habilitado = true;
    const { el, nav } = montar();
    await act(async () => {
      await Promise.resolve();
    });
    const hero = el.querySelector<HTMLButtonElement>(".cu-asist-hero");
    expect(hero).not.toBeNull();
    expect(hero!.textContent).toContain("Pregunta a tu IA por tus estrategias");
    expect(hero!.textContent).toContain("Conectar");
    expect(hero!.querySelectorAll(".cu-asist-pila .cu-asist-marca")).toHaveLength(4);
    expect(hero!.querySelector(".cu-asist-logo")).not.toBeNull();
    // Va justo debajo del bloque del perfil (primer ul.cu-grupo + pie).
    const cuerpo = el.querySelector(".cu")!;
    const hijos = [...cuerpo.children];
    expect(hijos.indexOf(hero!)).toBe(2);
    clic(hero!);
    expect(nav.ir).toHaveBeenCalledWith("asistentes");
  });

  it("muestra el resumen de asistentes conectados en el bloque destacado", async () => {
    asistentes.habilitado = true;
    listGrants.mockResolvedValue({
      data: [
        { client: { id: "c1", name: "Claude", uri: "", logo_uri: "" }, scopes: [], granted_at: "2026-12-12T10:00:00Z" },
        { client: { id: "c2", name: "Mistral Vibe", uri: "", logo_uri: "" }, scopes: [], granted_at: "2026-12-03T10:00:00Z" },
      ],
      error: null,
    });
    const { el } = montar();
    await act(async () => {
      await Promise.resolve();
    });
    const hero = el.querySelector<HTMLButtonElement>(".cu-asist-hero")!;
    expect(hero.textContent).toContain("2 asistentes conectados");
    expect(hero.textContent).toContain("Claude");
    expect(hero.textContent).toContain("Mistral Vibe");
    expect(hero.textContent).toContain("Gestionar");
    expect(hero.querySelectorAll(".cu-asist-pila .cu-asist-marca.off")).toHaveLength(2);
  });
});
