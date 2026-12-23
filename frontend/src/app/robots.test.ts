import { afterEach, describe, expect, it, vi } from "vitest";
import { BOTS_IA } from "@/lib/botsIA";
import robots from "./robots";

afterEach(() => vi.unstubAllEnvs());

const REGLAS_ESPERADAS = {
  allow: "/",
  disallow: ["/api/", "/admin/", "/cuenta/", "/blog/boletin/", "/en/blog/newsletter/"],
};

describe("robots", () => {
  it("permite rastrear producción a * y a todos los bots de IA con las mismas rutas y anuncia el sitemap", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(robots()).toEqual({
      rules: [
        { userAgent: "*", ...REGLAS_ESPERADAS },
        ...BOTS_IA.map((bot) => ({ userAgent: bot.nombre, ...REGLAS_ESPERADAS })),
      ],
      sitemap: ["https://vennett.app/sitemap.xml", "https://vennett.app/sitemap-screens.xml"],
    });
  });

  it("incluye por nombre los rastreadores de IA principales", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const resultado = robots();
    const reglas = Array.isArray(resultado.rules) ? resultado.rules : [resultado.rules];
    const agentes = reglas.map((regla) => regla.userAgent);
    for (const nombre of [
      "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot", "Claude-User",
      "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "CCBot",
      "Bytespider", "Amazonbot", "meta-externalagent", "Bingbot", "DuckAssistBot",
      "MistralAI-User", "cohere-ai",
    ]) {
      expect(agentes).toContain(nombre);
    }
  });

  it.each(["preview", "development", "", "otro", undefined])("bloquea el entorno %s", (entorno) => {
    vi.stubEnv("VERCEL_ENV", entorno);
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });
});
