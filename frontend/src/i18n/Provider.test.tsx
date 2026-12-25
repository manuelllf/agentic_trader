// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useTranslations } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guardarIdioma } from "@/lib/liga/api";
import { cargarDocumento } from "./documento";
import { AmbitoMensajesCliente, LanguageProvider, useLanguage } from "./Provider";
import type { Locale } from "./locale";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => window.location.pathname }));
vi.mock("@/lib/liga/cache", () => ({ refrescarPresentacion: vi.fn() }));
vi.mock("./documento", () => ({ cargarDocumento: vi.fn() }));
vi.mock("@/lib/liga/api", () => ({
  guardarIdioma: vi.fn(async (idioma: Locale): Promise<{ idioma: Locale } | string> => ({ idioma })),
}));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Contexto = ReturnType<typeof useLanguage>;
let contexto: Contexto | undefined;
let raiz: Root | undefined;
let contenedor: HTMLDivElement | undefined;

function Captura() {
  const valor = useLanguage();
  useEffect(() => { contexto = valor; });
  return null;
}

async function montar(inicial: Locale): Promise<void> {
  contenedor = document.createElement("div");
  document.body.append(contenedor);
  raiz = createRoot(contenedor);
  await act(async () => {
    raiz?.render(<LanguageProvider locale={inicial} messages={{ common_idioma: "Idioma" }}><Captura /></LanguageProvider>);
  });
}

function cookie(nombre: string): string | undefined {
  return document.cookie.split(";").map(item => item.trim())
    .find(item => item.startsWith(`${nombre}=`))?.slice(nombre.length + 1);
}

function catalogoEs() {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ common_idioma: "Idioma" }), { status: 200 })));
}

afterEach(async () => {
  if (raiz) await act(async () => raiz?.unmount());
  raiz = undefined;
  contenedor?.remove();
  contenedor = undefined;
  contexto = undefined;
  for (const nombre of ["vennett_locale", "vennett_visitor_locale"]) document.cookie = `${nombre}=; Path=/; Max-Age=0`;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("LanguageProvider en las páginas públicas con una URL por idioma", () => {
  // Navegando dentro de Next, / y /en comparten datos: salía la página en un idioma y el crucigrama en el otro.
  it("elegir inglés guarda la elección y carga entera la versión /en, con su query", async () => {
    document.cookie = "vennett_locale=es; Path=/"; // con elección guardada no se detecta el dispositivo
    window.history.replaceState({}, "", "/liga?vista=tabla");
    await montar("es");
    await act(async () => { await contexto?.selectLocale("en"); });
    expect(cargarDocumento).toHaveBeenCalledExactlyOnceWith("/en/liga?vista=tabla");
    expect(cookie("vennett_locale")).toBe("en");
    expect(cookie("vennett_visitor_locale")).toBe("en");
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("elegir español desde la portada en inglés carga la raíz", async () => {
    window.history.replaceState({}, "", "/en");
    await montar("en");
    await act(async () => { await contexto?.selectLocale("es"); });
    expect(cargarDocumento).toHaveBeenCalledExactlyOnceWith("/");
    expect(cookie("vennett_locale")).toBe("es");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("con sesión, el idioma se guarda en la cuenta antes de salir de la página", async () => {
    document.cookie = "vennett_locale=es; Path=/";
    window.history.replaceState({}, "", "/como-funciona");
    await montar("es");
    await act(async () => contexto?.setAccount({ id: "u6", locale: "es" }));
    await act(async () => { await contexto?.selectLocale("en"); });
    expect(guardarIdioma).toHaveBeenCalledWith("en", "u6");
    expect(vi.mocked(guardarIdioma).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(cargarDocumento).mock.invocationCallOrder[0]);
    expect(cookie("vennett_visitor_locale")).toBeUndefined();
  });

  it("si la cuenta no lo guarda, la elección queda en el dispositivo y se cambia igual", async () => {
    document.cookie = "vennett_locale=es; Path=/";
    window.history.replaceState({}, "", "/como-funciona");
    await montar("es");
    await act(async () => contexto?.setAccount({ id: "u7", locale: "es" }));
    vi.mocked(guardarIdioma).mockResolvedValueOnce("sin conexión");
    await act(async () => { await contexto?.selectLocale("en"); });
    expect(cookie("vennett_visitor_locale")).toBe("en");
    expect(cargarDocumento).toHaveBeenCalledWith("/en/how-it-works");
  });

  it("fuera de esas páginas cambia el idioma en el sitio, sin cambiar de URL", async () => {
    catalogoEs();
    window.history.replaceState({}, "", "/mias");
    await montar("en");
    await act(async () => { await contexto?.selectLocale("es"); });
    expect(router.push).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(contexto?.locale).toBe("es"));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("en una página pública el dispositivo en inglés no cambia el idioma: lo decide el aviso", async () => {
    catalogoEs();
    window.history.replaceState({}, "", "/criptico");
    await montar("es");
    await act(async () => {});
    expect(contexto?.locale).toBe("es");
    expect(document.documentElement.lang).toBe("es");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("si el servidor entrega otro idioma, por ejemplo al pasar de /liga a /en/liga, el proveedor lo sigue", async () => {
    await montar("es");
    expect(contexto?.locale).toBe("es");
    await act(async () => {
      raiz?.render(<LanguageProvider locale="en" messages={{ common_idioma: "Language" }}><Captura /></LanguageProvider>);
    });
    expect(contexto?.locale).toBe("en");
  });
});

describe("LanguageProvider en la entrada a la cuenta", () => {
  it("entrar por la URL en inglés deja el idioma en el dispositivo, sin marcar elección de visitante", async () => {
    window.history.replaceState({}, "", "/en/sign-in");
    await montar("en");
    expect(cookie("vennett_locale")).toBe("en");
    expect(cookie("vennett_visitor_locale")).toBeUndefined();
  });

  it("entrar por la URL en español deja el español en el dispositivo", async () => {
    window.history.replaceState({}, "", "/registrar");
    await montar("es");
    expect(cookie("vennett_locale")).toBe("es");
    expect(cookie("vennett_visitor_locale")).toBeUndefined();
  });

  it("con un idioma ya elegido en el dispositivo, la entrada no lo cambia", async () => {
    document.cookie = "vennett_locale=es; Path=/";
    window.history.replaceState({}, "", "/en/sign-in");
    await montar("en");
    expect(cookie("vennett_locale")).toBe("es");
  });

  it("fuera de las páginas de acceso no se escribe ninguna cookie al montar", async () => {
    window.history.replaceState({}, "", "/en/blog");
    await montar("en");
    expect(cookie("vennett_locale")).toBeUndefined();
  });
});

describe("LanguageProvider al entrar en la cuenta", () => {
  it("la elección hecha en la portada gana al idioma de la cuenta y se guarda en ella", async () => {
    document.cookie = "vennett_locale=en; Path=/";
    document.cookie = "vennett_visitor_locale=en; Path=/";
    await montar("en");
    await act(async () => contexto?.setAccount({ id: "u1", locale: "es" }));
    await vi.waitFor(() => expect(guardarIdioma).toHaveBeenCalledWith("en", "u1"));
    await vi.waitFor(() => expect(cookie("vennett_visitor_locale")).toBeUndefined());
    expect(contexto?.locale).toBe("en");
    expect(cookie("vennett_locale")).toBe("en");
  });

  it("sin idioma en la cuenta, se queda el que ya se ve y no se guarda nada", async () => {
    await montar("en");
    await act(async () => contexto?.setAccount({ id: "u2", locale: null }));
    expect(contexto?.locale).toBe("en");
    expect(guardarIdioma).not.toHaveBeenCalled();
    expect(cookie("vennett_locale")).toBeUndefined();
  });

  it("sin elección en este dispositivo, manda el idioma guardado en la cuenta", async () => {
    document.cookie = "vennett_locale=en; Path=/";
    catalogoEs();
    window.history.replaceState({}, "", "/mias");
    await montar("en");
    await act(async () => contexto?.setAccount({ id: "u3", locale: "es" }));
    await vi.waitFor(() => expect(contexto?.locale).toBe("es"));
    expect(guardarIdioma).not.toHaveBeenCalled();
    expect(cookie("vennett_locale")).toBe("es");
  });

  it.each([["/en/screener", "en", "es"], ["/screener", "es", "en"]] as const)(
    "en %s la cuenta en otro idioma no mezcla los textos de la página", async (ruta, pagina, perfil) => {
      catalogoEs();
      window.history.replaceState({}, "", ruta);
      await montar(pagina);
      await act(async () => contexto?.setAccount({ id: "u8", locale: perfil }));
      expect(contexto?.locale).toBe(pagina);
      expect(document.documentElement.lang).toBe(pagina);
      expect(fetch).not.toHaveBeenCalled();
      expect(cookie("vennett_locale")).toBe(perfil);
    });

  it("al pasar de una página pública a la app, manda el idioma de la cuenta", async () => {
    catalogoEs();
    window.history.replaceState({}, "", "/en/screener");
    await montar("en");
    await act(async () => contexto?.setAccount({ id: "u9", locale: "es" }));
    window.history.replaceState({}, "", "/mias");
    await act(async () => {
      raiz?.render(<LanguageProvider locale="en" messages={{ common_idioma: "Language" }}><Captura /></LanguageProvider>);
    });
    await vi.waitFor(() => expect(contexto?.locale).toBe("es"));
  });

  it("un idioma elegido dentro de la app no se deshace al navegar", async () => {
    catalogoEs();
    window.history.replaceState({}, "", "/mias");
    await montar("en");
    await act(async () => contexto?.setAccount({ id: "u10", locale: "en" }));
    await act(async () => { await contexto?.selectLocale("es"); });
    window.history.replaceState({}, "", "/cuenta");
    await act(async () => {
      raiz?.render(<LanguageProvider locale="en" messages={{ common_idioma: "Language" }}><Captura /></LanguageProvider>);
    });
    expect(contexto?.locale).toBe("es");
  });

  it("al salir de la cuenta se queda el idioma, aunque el dispositivo esté en otro", async () => {
    document.cookie = "vennett_locale=es; Path=/";
    await montar("es");
    await act(async () => contexto?.setAccount({ id: "u4", locale: "es" }));
    await act(async () => contexto?.setAccount(null));
    expect(contexto?.locale).toBe("es");
  });

  it("si no se puede guardar, la elección de la portada se conserva para reintentarlo", async () => {
    vi.mocked(guardarIdioma).mockResolvedValueOnce("sin conexión");
    document.cookie = "vennett_locale=en; Path=/";
    document.cookie = "vennett_visitor_locale=en; Path=/";
    await montar("en");
    await act(async () => contexto?.setAccount({ id: "u5", locale: "es" }));
    await vi.waitFor(() => expect(contexto?.failure).toBe(true));
    expect(cookie("vennett_visitor_locale")).toBe("en");
  });
});

describe("AmbitoMensajesCliente y recarga de catálogo completo", () => {
  function Lector() {
    const t = useTranslations();
    const valor = useLanguage();
    useEffect(() => { contexto = valor; });
    return <span data-testid="texto">{`${t("common_idioma")}|${t("extra_clave")}`}</span>;
  }

  it("mezcla el ámbito de la sección con el shell raíz y usa el catálogo completo al cambiar de idioma en cliente", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/en")) {
        return new Response(JSON.stringify({ common_idioma: "Language", extra_clave: "Extra EN" }), { status: 200 });
      }
      return new Response(JSON.stringify({ common_idioma: "Idioma", extra_clave: "Extra ES" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    document.cookie = "vennett_locale=es; Path=/";
    window.history.replaceState({}, "", "/mias");
    contenedor = document.createElement("div");
    document.body.append(contenedor);
    raiz = createRoot(contenedor);
    await act(async () => {
      raiz?.render(
        <LanguageProvider locale="es" messages={{ common_idioma: "Idioma" }}>
          <AmbitoMensajesCliente locale="es" messages={{ extra_clave: "Extra ES" }}>
            <Lector />
          </AmbitoMensajesCliente>
        </LanguageProvider>,
      );
    });
    expect(contenedor.textContent).toBe("Idioma|Extra ES");

    // Cambia a inglés en cliente: antes de que llegue router.refresh(), usa el catálogo completo descargado.
    await act(async () => { await contexto?.selectLocale("en"); });
    await vi.waitFor(() => expect(contenedor?.textContent).toBe("Language|Extra EN"));

    // Simula la respuesta de router.refresh() con shell y ámbito en inglés.
    await act(async () => {
      raiz?.render(
        <LanguageProvider locale="en" messages={{ common_idioma: "Language" }}>
          <AmbitoMensajesCliente locale="en" messages={{ extra_clave: "Extra EN" }}>
            <Lector />
          </AmbitoMensajesCliente>
        </LanguageProvider>,
      );
    });
    expect(contenedor.textContent).toBe("Language|Extra EN");

    // Volver a español debe pedir el catálogo completo en español, nunca reutilizar el shell inicial parcial.
    await act(async () => { await contexto?.selectLocale("es"); });
    await vi.waitFor(() => expect(contenedor?.textContent).toBe("Idioma|Extra ES"));
    expect(fetchMock).toHaveBeenCalledWith("/api/i18n/catalog/es", { cache: "force-cache" });
  });

  it("con el idioma ya puesto por el servidor y un ámbito en otro idioma, descarga el catálogo de ese idioma y no muestra claves crudas", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/en")) {
        return new Response(JSON.stringify({ common_idioma: "Language", extra_clave: "Extra EN" }), { status: 200 });
      }
      return new Response(JSON.stringify({ common_idioma: "Idioma", extra_clave: "Extra ES" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    window.history.replaceState({}, "", "/entrar");
    contenedor = document.createElement("div");
    document.body.append(contenedor);
    raiz = createRoot(contenedor);
    await act(async () => {
      raiz?.render(
        <LanguageProvider locale="en" messages={{ common_idioma: "Language" }}>
          <AmbitoMensajesCliente locale="es" messages={{ extra_clave: "Extra ES" }}>
            <Lector />
          </AmbitoMensajesCliente>
        </LanguageProvider>,
      );
    });
    await vi.waitFor(() => expect(contenedor?.textContent).toBe("Language|Extra EN"));
    expect(fetchMock).toHaveBeenCalledWith("/api/i18n/catalog/en", { cache: "force-cache" });
  });
});
