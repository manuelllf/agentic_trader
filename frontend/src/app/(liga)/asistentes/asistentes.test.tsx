// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "use-intl/core";
import asistentesEs from "@vennett/textos/messages/es/asistentes.json";
import asistentesEn from "@vennett/textos/messages/en/asistentes.json";
import appCuentaEs from "@vennett/textos/messages/es/appCuenta.json";
import appCuentaEn from "@vennett/textos/messages/en/appCuenta.json";

const idioma = vi.hoisted(() => ({ valor: "es" as "es" | "en" }));
const catalogos = vi.hoisted(() => ({
  es: {} as Record<string, string>,
  en: {} as Record<string, string>,
}));
Object.assign(catalogos.es, asistentesEs, appCuentaEs);
Object.assign(catalogos.en, asistentesEn, appCuentaEn);

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () =>
    createTranslator({ locale: idioma.valor, messages: catalogos[idioma.valor] }) as unknown as (
      clave: string,
    ) => string,
  getLocale: async () => idioma.valor,
}));

vi.mock("@/components/Enlace", () => ({
  default: (p: { href: string; className?: string; children: ReactNode }) => (
    <a href={p.href} className={p.className}>
      {p.children}
    </a>
  ),
}));

import AsistentesPagina, { generateMetadata } from "./page";
import { CapturaAsistente } from "./CapturaAsistente";

const valorOriginal = process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED;

beforeEach(() => {
  idioma.valor = "es";
  process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED = "true";
});

afterEach(() => {
  if (valorOriginal === undefined) delete process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED;
  else process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED = valorOriginal;
  vi.unstubAllGlobals();
});

async function pintar(locale: "es" | "en" = "es"): Promise<string> {
  idioma.valor = locale;
  const elemento = await AsistentesPagina();
  return renderToStaticMarkup(elemento as ReactNode)
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"');
}

describe("página pública de asistentes", () => {
  it("responde 404 si el MCP personal no está activo", async () => {
    delete process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED;
    await expect(AsistentesPagina()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    await expect(generateMetadata()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");

    process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED = "false";
    await expect(AsistentesPagina()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("solo existe con el flag a true y pinta el contenido en español", async () => {
    const html = await pintar("es");
    expect(html).toContain(`<h1>${asistentesEs.asistentes_titulo}</h1>`);
    expect(html).toContain(asistentesEs.asistentes_bajada);
    expect(html).toContain(asistentesEs.asistentes_ejemplo_etiqueta);
    expect(html).toContain(asistentesEs.asistentes_ejemplo_resultados_pregunta);
    expect(html).toContain(asistentesEs.asistentes_ejemplo_posiciones_respuesta_1);
    expect(html).toContain(asistentesEs.asistentes_ejemplo_borrador_respuesta_1);
    expect(html).toContain(asistentesEs.asistentes_limites_titulo);
    expect(html).toContain(asistentesEs.asistentes_limites_leer_texto);
    expect(html).toContain(asistentesEs.asistentes_limites_escribir_texto);
    expect(html).toContain(asistentesEs.asistentes_limites_no_hacer_texto);
    expect(html).toContain(asistentesEs.asistentes_limites_no_ver_texto);
    expect(html).toContain(asistentesEs.asistentes_guia_titulo);
    expect(html).toContain(asistentesEs.asistentes_guia_extra);
    expect(html).toContain(asistentesEs.asistentes_privacidad_texto);
    expect(html).toContain(asistentesEs.asistentes_crear_titulo);
    expect(html).not.toContain("todavía no está disponible");
    expect(html).not.toContain("próximamente");
  });

  it("muestra la guía por proveedor con la dirección, Claude y su cliente público", async () => {
    const html = await pintar("es");
    expect(html).toContain("https://vennett.app/api/mcp/me");
    expect(html).toContain("Copiar dirección");
    expect(html).toContain("Claude");
    expect(html).toContain("ChatGPT");
    expect(html).toContain("Mistral Vibe");
    expect(html).toContain("Perplexity");
    expect(html).toContain("Your own OAuth client");
    expect(html).toContain("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");
    expect(html).toContain("Identificador de cliente (público)");
    expect(html).toContain("Vale cualquier otro cliente que admita servidores MCP");
  });

  it("enlaza la privacidad, la gestión en Cuenta y el alta de estrategia", async () => {
    const html = await pintar("es");
    expect(html).toContain(asistentesEs.asistentes_cuenta_titulo);
    expect(html).toContain('href="/legal/privacidad"');
    expect(html).toContain('href="/cuenta/asistentes"');
    expect(html).toContain(asistentesEs.asistentes_cuenta_enlace);
    expect(html).toContain('href="/registrar?next=/crear"');
  });

  it("deja dos huecos de captura pendientes sin inventar imágenes", async () => {
    const html = await pintar("es");
    const pendientes = html.match(new RegExp(asistentesEs.asistentes_captura_pendiente, "g")) ?? [];
    expect(pendientes).toHaveLength(2);
    expect(html).toContain("asist-captura-portatil");
    expect(html).toContain("asist-captura-movil");
    expect(html).not.toContain("<img");
  });

  it("el hueco de captura pinta la imagen cuando recibe una ruta", () => {
    const conImagen = renderToStaticMarkup(
      <CapturaAsistente
        tipo="portatil"
        src="/capturas/cuenta.png"
        alt="Cuenta"
        etiqueta="Vista en portátil"
        pendiente="Captura pendiente"
      />,
    );
    expect(conImagen).toContain('<img');
    expect(conImagen).toContain('src="/capturas/cuenta.png"');
    expect(conImagen).toContain('alt="Cuenta"');
    expect(conImagen).not.toContain("Captura pendiente");

    const sinImagen = renderToStaticMarkup(
      <CapturaAsistente
        tipo="movil"
        alt="Cuenta"
        etiqueta="Vista en móvil"
        pendiente="Captura pendiente"
      />,
    );
    expect(sinImagen).not.toContain("<img");
    expect(sinImagen).toContain("Captura pendiente");
  });
});

describe("metadatos y versión inglesa", () => {
  it("declara canónica y hreflang español e inglés", async () => {
    idioma.valor = "es";
    const es = await generateMetadata();
    expect(es.alternates?.canonical).toBe("https://vennett.app/asistentes");
    expect(es.alternates?.languages).toEqual({
      es: "https://vennett.app/asistentes",
      en: "https://vennett.app/en/assistants",
      "x-default": "https://vennett.app/asistentes",
    });

    idioma.valor = "en";
    const en = await generateMetadata();
    expect(en.alternates?.canonical).toBe("https://vennett.app/en/assistants");
    expect(en.alternates?.languages).toEqual({
      es: "https://vennett.app/asistentes",
      en: "https://vennett.app/en/assistants",
      "x-default": "https://vennett.app/asistentes",
    });
  });

  it("pinta la página en inglés", async () => {
    const html = await pintar("en");
    expect(html).toContain(`<h1>${asistentesEn.asistentes_titulo}</h1>`);
    expect(html).toContain(asistentesEn.asistentes_ejemplo_etiqueta);
    expect(html).toContain(asistentesEn.asistentes_limites_no_ver_texto);
    expect(html).toContain(asistentesEn.asistentes_captura_pendiente);
    expect(html).toContain("Your own OAuth client");
    expect(html).toContain("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");
  });
});

describe("interacción de la página", () => {
  let root: Root | undefined;
  let host: HTMLDivElement | undefined;
  const clipboard = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
    clipboard.mockClear();
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    host?.remove();
    root = undefined;
    host = undefined;
  });

  it("cambia de conversación y de proveedor y copia dirección y cliente", async () => {
    idioma.valor = "es";
    const elemento = await AsistentesPagina();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(elemento as ReactNode);
    });

    const boton = (texto: string) =>
      [...host!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === texto);

    await act(async () => {
      boton("Borrador")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(boton("Borrador")?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector<HTMLElement>("#asist-hilo-borrador")?.hidden).toBe(false);
    expect(host.querySelector<HTMLElement>("#asist-hilo-resultados")?.hidden).toBe(true);

    await act(async () => {
      boton("Copiar dirección")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(clipboard).toHaveBeenCalledWith("https://vennett.app/api/mcp/me");
    expect(host.textContent).toContain("Dirección copiada");

    await act(async () => {
      host!.querySelector<HTMLButtonElement>('[role="tab"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await act(async () => {
      const tabChatGpt = [...host!.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) =>
        b.textContent?.includes("ChatGPT"),
      );
      tabChatGpt?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(host.querySelector<HTMLElement>("#asist-panel-openai")?.hidden).toBe(false);
    expect(host.querySelector<HTMLElement>("#asist-panel-claude")?.hidden).toBe(true);

    await act(async () => {
      const tabClaude = [...host!.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) =>
        b.textContent?.includes("Claude"),
      );
      tabClaude?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const copiarCliente = host.querySelector<HTMLButtonElement>(".asist-codigo");
    await act(async () => {
      copiarCliente?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(clipboard).toHaveBeenCalledWith("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");
    expect(copiarCliente?.textContent).toContain("Copiado");
  });
});
