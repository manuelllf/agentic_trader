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

import { LIMITES_MINUTO } from "@/lib/mcp/guardas";
import { HERRAMIENTAS_PERSONALES } from "@/lib/mcp/herramientas/personales";
import { HERRAMIENTAS_PUBLICAS } from "@/lib/mcp/herramientas/publicas";
import AsistentesPagina, { generateMetadata } from "./page";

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

describe("página pública del servidor MCP", () => {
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
    expect(html).not.toContain("<img");
    expect(html).toContain(asistentesEs.asistentes_limites_titulo);
    expect(html).toContain(asistentesEs.asistentes_limites_leer_texto);
    expect(html).toContain(asistentesEs.asistentes_limites_escribir_texto);
    expect(html).toContain(asistentesEs.asistentes_limites_no_hacer_texto);
    expect(html).toContain(asistentesEs.asistentes_limites_no_ver_texto);
    expect(html).toContain(asistentesEs.asistentes_guia_titulo);
    expect(html).toContain(asistentesEs.asistentes_guia_extra);
    expect(html).toContain(asistentesEs.asistentes_privacidad_texto);
    expect(html).toContain(asistentesEs.asistentes_crear_titulo);
    expect(html).toContain("sí puede consultarlo en tu cuenta");
    expect(html).not.toContain("Las herramientas de Vennett no envían tu correo");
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

  it("presenta los dos conectores con su dirección en los dos idiomas", async () => {
    for (const idiomaPagina of ["es", "en"] as const) {
      const html = await pintar(idiomaPagina);
      expect(html).toContain("<code>https://vennett.app/api/mcp</code>");
      expect(html).toContain("<code>https://vennett.app/api/mcp/me</code>");
    }
  });

  it("lista exactamente las herramientas que publica cada servidor", async () => {
    const html = await pintar("es");
    const bloque = (id: string) => [...(html.split(`id="${id}"`)[1]?.split("</dl>")[0] ?? "").matchAll(/<code>([a-z_]+)<\/code>/g)].map((m) => m[1]);
    expect(bloque("herramientas-publicas").sort()).toEqual(HERRAMIENTAS_PUBLICAS.map((h) => h.nombre).sort());
    expect(bloque("herramientas-personales").sort()).toEqual(HERRAMIENTAS_PERSONALES.map((h) => h.nombre).sort());
  });

  it("cuenta las herramientas y publica los límites que aplica el servidor", async () => {
    const es = await pintar("es");
    expect(es).toContain(`Sin cuenta · ${HERRAMIENTAS_PUBLICAS.length} herramientas`);
    expect(es).toContain(`Con tu cuenta · ${HERRAMIENTAS_PERSONALES.length} herramientas`);
    expect(es).toContain(`Las ${HERRAMIENTAS_PUBLICAS.length} de arriba`);
    expect(es).toContain(`${LIMITES_MINUTO.publicoPorIp} peticiones por minuto`);
    const en = await pintar("en");
    expect(en).toContain(`With your account · ${HERRAMIENTAS_PERSONALES.length} tools`);
    expect(en).toContain(`${LIMITES_MINUTO.publicoPorIp} requests per minute`);
    expect(en).toContain(`${LIMITES_MINUTO.personalPorCuenta} per minute for each account and ${LIMITES_MINUTO.personalPorIp} from`);
  });

  it("enlaza la ficha de Glama en español y en inglés, sin imagen", async () => {
    const url = "https://glama.ai/mcp/connectors/app.vennett/vennett";
    const es = await pintar("es");
    expect(es).toContain(`href="${url}"`);
    expect(es).toContain(asistentesEs.asistentes_glama_enlace);
    const en = await pintar("en");
    expect(en).toContain(`href="${url}"`);
    expect(en).toContain(asistentesEn.asistentes_glama_enlace);
    expect(en).not.toContain("<img");
  });

  it("enlaza la privacidad, la gestión en Cuenta, la guía y el alta de estrategia", async () => {
    const html = await pintar("es");
    expect(html).toContain(asistentesEs.asistentes_cuenta_titulo);
    expect(html).toContain('href="/legal/privacidad"');
    expect(html).toContain('href="/cuenta/asistentes"');
    expect(html).toContain(asistentesEs.asistentes_cuenta_enlace);
    expect(html).toContain(asistentesEs.asistentes_guia_mcp_enlace);
    expect(html).toContain('href="/aprender/que-es-mcp"');
    expect(html).toContain('href="/registrar?next=/crear"');
  });

  it("declara migas de pan y las siete preguntas frecuentes en datos estructurados", async () => {
    const html = await pintar("es");
    const scripts = [...html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)].flatMap((m) => {
      const parsed = JSON.parse(m[1].replaceAll("&quot;", '"').replaceAll("&amp;", "&")) as Record<string, unknown> | Record<string, unknown>[];
      return Array.isArray(parsed) ? parsed : [parsed];
    });
    const migas = scripts.find((s) => s["@type"] === "BreadcrumbList");
    expect(migas?.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Vennett", item: "https://vennett.app/" },
      { "@type": "ListItem", position: 2, name: asistentesEs.asistentes_titulo, item: "https://vennett.app/mcp" },
    ]);
    const faq = scripts.find((s) => s["@type"] === "FAQPage") as { mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }> };
    expect(faq.mainEntity).toHaveLength(7);
    for (const pregunta of faq.mainEntity) expect(pregunta.acceptedAnswer.text).not.toMatch(/[{}]/);
    expect(faq.mainEntity[5]).toEqual({
      "@type": "Question",
      name: asistentesEs.asistentes_faq_6_titulo,
      acceptedAnswer: { "@type": "Answer", text: asistentesEs.asistentes_faq_6_texto },
    });
  });

});

describe("metadatos y versión inglesa", () => {
  it("declara canónica y hreflang español e inglés", async () => {
    idioma.valor = "es";
    const es = await generateMetadata();
    expect(es.alternates?.canonical).toBe("https://vennett.app/mcp");
    expect(es.alternates?.languages).toEqual({
      es: "https://vennett.app/mcp",
      en: "https://vennett.app/en/mcp",
      "x-default": "https://vennett.app/en/mcp",
    });

    expect(es.openGraph?.images).toMatchObject([{ url: "https://vennett.app/og-mcp-es.png" }]);

    idioma.valor = "en";
    const en = await generateMetadata();
    expect(en.openGraph?.images).toMatchObject([{ url: "https://vennett.app/og-mcp-en.png" }]);
    expect(en.alternates?.canonical).toBe("https://vennett.app/en/mcp");
    expect(en.alternates?.languages).toEqual({
      es: "https://vennett.app/mcp",
      en: "https://vennett.app/en/mcp",
      "x-default": "https://vennett.app/en/mcp",
    });
  });

  it("pinta la página en inglés", async () => {
    const html = await pintar("en");
    expect(html).toContain(`<h1>${asistentesEn.asistentes_titulo}</h1>`);
    expect(html).toContain(asistentesEn.asistentes_limites_no_ver_texto);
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
      boton("Copiar dirección")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(clipboard).toHaveBeenCalledWith("https://vennett.app/api/mcp");
    await act(async () => {
      host!.querySelector<HTMLButtonElement>("#conectar .asist-url-strip button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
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

  it("si la copia falla, enseña el fallo y no finge que copió", async () => {
    clipboard.mockRejectedValueOnce(new Error("sin permiso"));
    idioma.valor = "es";
    const elemento = await AsistentesPagina();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(elemento as ReactNode);
    });
    const boton = [...host!.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.trim().startsWith("Copiar dirección"),
    );
    await act(async () => {
      boton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
    });
    expect(host.textContent).toContain("No se pudo copiar. Copia el texto a mano.");
    expect(host.textContent).not.toContain("Dirección copiada");
  });
});
