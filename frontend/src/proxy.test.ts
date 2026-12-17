import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOTS_IA } from "./lib/botsIA";
import { proxy } from "./proxy";

afterEach(() => vi.restoreAllMocks());

const pedir = (ruta: string, cabeceras: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://vennett.app${ruta}`, { headers: cabeceras }));
const EN = { "accept-language": "en-US,en;q=0.9" };

describe("proxy: páginas retiradas", () => {
  it.each(["/planes", "/en/planes", "/premio", "/premios", "/premio-anual", "/en/premio"])("%s responde 410 y noindex", (ruta) => {
    const r = pedir(ruta);
    expect(r.status).toBe(410);
    expect(r.headers.get("x-robots-tag")).toContain("noindex");
  });
  it("las rutas parecidas no se tocan", () => {
    expect(pedir("/planetas").status).toBe(200);
    expect(pedir("/cuenta/plan").status).toBe(200);
  });
});

describe("proxy: redirecciones permanentes 308", () => {
  it.each([
    ["/aprender/que-es-la-liga", "https://vennett.app/aprender/que-es-vennett"],
    ["/aprender/que-es-la-liga/", "https://vennett.app/aprender/que-es-vennett"],
    ["/en/aprender/que-es-la-liga", "https://vennett.app/en/aprender/que-es-vennett"],
    ["/en/aprender/que-es-la-liga/", "https://vennett.app/en/aprender/que-es-vennett"],
    ["/aprender/que-es-la-liga?utm_source=test", "https://vennett.app/aprender/que-es-vennett?utm_source=test"],
    ["/asistentes", "https://vennett.app/mcp"],
    ["/asistentes/", "https://vennett.app/mcp"],
    ["/asistentes?utm_source=test", "https://vennett.app/mcp?utm_source=test"],
    ["/en/assistants", "https://vennett.app/en/mcp"],
    ["/en/assistants/", "https://vennett.app/en/mcp"],
  ])("%s redirige con 308 a %s", (origen, destino) => {
    const r = pedir(origen);
    expect(r.status).toBe(308);
    expect(r.headers.get("location")).toBe(destino);
  });
});

describe("proxy: CSP con nonce", () => {
  it("añade nonce y Content-Security-Policy-Report-Only en petición y respuesta", () => {
    const r = pedir("/calculadoras");
    const nonce = r.headers.get("x-middleware-request-x-nonce");
    expect(nonce).toBeTruthy();
    expect(r.headers.get("content-security-policy-report-only")).toContain(`'nonce-${nonce}'`);
    expect(r.headers.get("x-middleware-request-content-security-policy-report-only")).toContain(`'nonce-${nonce}'`);
  });

  it("la respuesta no lleva Content-Security-Policy exigida: Next dejaría los scripts sin nonce", () => {
    const r = pedir("/calculadoras");
    expect(r.headers.get("content-security-policy")).toBeNull();
    expect(r.headers.get("content-security-policy-report-only")).toContain("report-uri /api/csp-report");
    expect(r.headers.get("reporting-endpoints")).toContain("/api/csp-report");
  });
});

describe("proxy: registro estructurado de bots de IA", () => {
  it.each(BOTS_IA.map((bot) => [bot.nombre, bot.tipo] as const))(
    "registra una línea JSON con ruta, tipo y nombre para %s sin datos personales",
    (nombre, tipo) => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      pedir("/calculadoras/fire?utm_source=ia", {
        "user-agent": `Mozilla/5.0 (compatible; ${nombre}/1.0)`,
        "x-forwarded-for": "203.0.113.10",
      });
      expect(logSpy).toHaveBeenCalledTimes(1);
      const linea = logSpy.mock.calls[0][0] as string;
      expect(JSON.parse(linea)).toEqual({
        evento: "bot_ia",
        nombre,
        tipo,
        ruta: "/calculadoras/fire",
      });
      expect(linea).not.toContain("203.0.113.10");
      expect(linea).not.toContain("utm_source");
    },
  );

  it("no registra nada para un navegador normal ni sin User-Agent", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    pedir("/", {
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });
    pedir("/calculadoras");
    expect(logSpy).not.toHaveBeenCalled();
  });
});

describe("proxy: idioma en las páginas públicas", () => {
  it("un dispositivo en inglés no se redirige: la página pública se queda en español", () => {
    for (const ruta of ["/", "/como-funciona", "/blog", "/criptico/12"]) {
      const r = pedir(ruta, EN);
      expect(r.status).toBe(200);
      expect(r.headers.get("location")).toBeNull();
      expect(r.headers.get("content-language")).toBe("es");
    }
  });

  it("la pantalla de la app sigue al idioma del dispositivo, sin redirección", () => {
    const r = pedir("/liga?vista=tabla", EN);
    expect(r.status).toBe(200);
    expect(r.headers.get("location")).toBeNull();
    expect(r.headers.get("content-language")).toBe("en");
  });

  it("la elección guardada, un dispositivo en español o un buscador sin cabecera no se redirigen", () => {
    expect(pedir("/liga", { ...EN, cookie: "vennett_locale=es" }).status).toBe(200);
    expect(pedir("/liga", { "accept-language": "es-ES" }).status).toBe(200);
    const buscador = pedir("/liga");
    expect(buscador.status).toBe(200);
    expect(buscador.headers.get("content-language")).toBe("es");
  });

  it("las páginas privadas no se redirigen ni se reescriben", () => {
    expect(pedir("/cuenta", EN).status).toBe(200);
    expect(pedir("/auth/callback", EN).status).toBe(200);
  });

  it("/en/<página pública> sirve la página española con el idioma marcado como inglés", () => {
    for (const [ruta, destino] of [["/en", "/"], ["/en/liga", "/liga"], ["/en/legal/terminos", "/legal/terminos"],
      ["/en/aprender/que-es-vennett", "/aprender/que-es-vennett"], ["/en/entrar", "/entrar"],
      ["/en/quienes-somos", "/quienes-somos"], ["/en/politica-editorial", "/politica-editorial"],
      ["/en/calculadoras", "/calculadoras"], ["/en/calculadoras/interes-compuesto", "/calculadoras/interes-compuesto"],
      ["/en/mcp", "/mcp"]]) {
      const r = pedir(ruta);
      expect(r.headers.get("x-middleware-rewrite")).toBe(`https://vennett.app${destino}`);
      expect(r.headers.get("x-middleware-request-x-vennett-idioma")).toBe("en");
      expect(r.headers.get("content-language")).toBe("en");
    }
  });

  it("el idioma de la ruta gana a la cookie y al dispositivo", () => {
    const r = pedir("/en/liga", { cookie: "vennett_locale=es", "accept-language": "es-ES" });
    expect(r.headers.get("x-middleware-rewrite")).toBe("https://vennett.app/liga");
    expect(r.headers.get("content-language")).toBe("en");
  });

  it("en inglés lo que no es una página pública con versión no se reescribe: blog y críptico tienen sus ficheros", () => {
    for (const ruta of ["/en/blog", "/en/blog/un-articulo", "/en/criptico", "/en/criptico/3", "/en/criptico/archivo", "/en/cuenta", "/en/admin", "/en/asistentes"]) {
      const r = pedir(ruta);
      expect(r.headers.get("x-middleware-rewrite")).toBeNull();
      expect(r.headers.get("x-middleware-request-x-vennett-idioma")).toBe("en");
    }
  });
});

describe("proxy: versiones Markdown (.md)", () => {
  it.each([
    ["/calculadoras.md", "/md/calculadoras", "es"],
    ["/en/calculadoras.md", "/md/calculadoras", "en"],
    ["/calculadoras/interes-compuesto.md", "/md/calculadoras/interes-compuesto", "es"],
    ["/en/calculadoras/fire.md", "/md/calculadoras/fire", "en"],
    ["/aprender/que-es-vennett.md", "/md/aprender/que-es-vennett", "es"],
    ["/en/aprender/leer-un-10-q.md", "/md/aprender/leer-un-10-q", "en"],
    ["/blog/un-articulo.md", "/md/blog/un-articulo", "es"],
    ["/en/blog/un-articulo.md", "/md/blog/un-articulo", "en"],
  ])("%s reescribe a %s con idioma %s y conserva CSP con nonce", (ruta, destino, idioma) => {
    const r = pedir(ruta);
    expect(r.headers.get("x-middleware-rewrite")).toBe(`https://vennett.app${destino}`);
    expect(r.headers.get("x-middleware-request-x-vennett-idioma")).toBe(idioma);
    expect(r.headers.get("content-language")).toBe(idioma);
    const nonce = r.headers.get("x-middleware-request-x-nonce");
    expect(nonce).toBeTruthy();
    expect(r.headers.get("content-security-policy-report-only")).toContain(`'nonce-${nonce}'`);
  });

  it("redirige con 308 la guía renombrada también en versión .md", () => {
    const rEs = pedir("/aprender/que-es-la-liga.md");
    expect(rEs.status).toBe(308);
    expect(rEs.headers.get("location")).toBe("https://vennett.app/aprender/que-es-vennett.md");

    const rEn = pedir("/en/aprender/que-es-la-liga.md");
    expect(rEn.status).toBe(308);
    expect(rEn.headers.get("location")).toBe("https://vennett.app/en/aprender/que-es-vennett.md");
  });

  it("no reescribe rutas .md fuera del conjunto público permitido", () => {
    for (const ruta of ["/cuenta.md", "/en/admin.md", "/liga.md"]) {
      expect(pedir(ruta).headers.get("x-middleware-rewrite")).toBeNull();
    }
  });
});

describe("proxy: Vary", () => {
  it("no varía por idioma ni cookie cuando la URL fija el idioma, un .md o llms.txt (la CDN los comparte)", () => {
    for (const ruta of ["/en/calculadoras/fire", "/calculadoras/fire.md", "/en/calculadoras/fire.md", "/llms.txt"]) {
      expect(pedir(ruta).headers.get("vary") ?? "", ruta).not.toContain("Cookie");
    }
  });
  it("sí varía en las rutas cuyo idioma sale del dispositivo", () => {
    expect(pedir("/liga", EN).headers.get("vary")).toContain("Accept-Language");
  });
});
