import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOTS_IA } from "./lib/botsIA";
import { proxy } from "./proxy";

afterEach(() => vi.restoreAllMocks());

const pedir = (ruta: string, cabeceras: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://vennett.app${ruta}`, { headers: cabeceras }));
const EN = { "accept-language": "en-US,en;q=0.9" };

describe("proxy: páginas retiradas", () => {
  it.each(["/planes", "/en/planes", "/premio", "/premios", "/premio-anual", "/en/premio",
    "/aprender/el-premio", "/en/aprender/el-premio", "/en/learn/el-premio", "/legal/bases-premio", "/en/legal/bases-premio"])("%s responde 410 y noindex", (ruta) => {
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
    ["/en/aprender/que-es-la-liga", "https://vennett.app/en/learn/what-is-vennett"],
    ["/en/aprender/que-es-la-liga/", "https://vennett.app/en/learn/what-is-vennett"],
    ["/aprender/que-es-la-liga?utm_source=test", "https://vennett.app/aprender/que-es-vennett?utm_source=test"],
    ["/asistentes", "https://vennett.app/mcp"],
    ["/asistentes/", "https://vennett.app/mcp"],
    ["/asistentes?utm_source=test", "https://vennett.app/mcp?utm_source=test"],
    ["/en/assistants", "https://vennett.app/en/mcp"],
    ["/en/assistants/", "https://vennett.app/en/mcp"],
    ["/pantallas", "https://vennett.app/screener"],
    ["/pantallas/", "https://vennett.app/screener"],
    ["/pantallas?utm_source=test", "https://vennett.app/screener?utm_source=test"],
    ["/pantallas/acciones-per-bajo-eeuu", "https://vennett.app/screener/acciones-per-bajo-eeuu"],
    ["/en/screens", "https://vennett.app/en/screener"],
    ["/en/screens/", "https://vennett.app/en/screener"],
    ["/en/screens?utm_source=test", "https://vennett.app/en/screener?utm_source=test"],
    ["/en/screens/low-pe-us-stocks", "https://vennett.app/en/screener/low-pe-us-stocks"],
    ["/en/pantallas", "https://vennett.app/en/screener"],
    ["/screener/low-pe-us-stocks", "https://vennett.app/screener/acciones-per-bajo-eeuu"],
    ["/screener/top-rated-sp500-stocks", "https://vennett.app/screener/mejores-sp500"],
    ["/screener/low-pe-us-stocks?utm_source=test", "https://vennett.app/screener/acciones-per-bajo-eeuu?utm_source=test"],
  ])("%s redirige con 308 a %s", (origen, destino) => {
    const r = pedir(origen);
    expect(r.status).toBe(308);
    expect(r.headers.get("location")).toBe(destino);
  });

  it.each([
    ["/en/como-funciona", "https://vennett.app/en/how-it-works"],
    ["/en/entrar", "https://vennett.app/en/sign-in"],
    ["/en/registrar", "https://vennett.app/en/sign-up"],
    ["/en/recuperar", "https://vennett.app/en/recover"],
    ["/en/quienes-somos", "https://vennett.app/en/about-us"],
    ["/en/politica-editorial", "https://vennett.app/en/editorial-policy"],
    ["/en/aprender", "https://vennett.app/en/learn"],
    ["/en/aprender/que-es-vennett", "https://vennett.app/en/learn/what-is-vennett"],
    ["/en/estrategias/alpha-agente-ia", "https://vennett.app/en/strategies/alpha-ai-agent"],
    ["/en/estrategias/estrategia-calidad", "https://vennett.app/en/strategies/strategy-quality"],
    ["/en/calculadoras", "https://vennett.app/en/calculators"],
    ["/en/calculadoras/interes-compuesto", "https://vennett.app/en/calculators/compound-interest"],
    ["/en/calculadoras/activos?x=1", "https://vennett.app/en/calculators/assets?x=1"],
    ["/en/legal/aviso", "https://vennett.app/en/legal/notice"],
    ["/en/legal/privacidad", "https://vennett.app/en/legal/privacy"],
    ["/en/legal/terminos", "https://vennett.app/en/legal/terms"],
    ["/en/legal/borrar-cuenta", "https://vennett.app/en/legal/delete-account"],
    ["/en/blog/boletin", "https://vennett.app/en/blog/newsletter"],
    ["/en/blog/boletin/baja?token=x", "https://vennett.app/en/blog/newsletter/unsubscribe?token=x"],
    ["/en/blog/boletin/confirmar", "https://vennett.app/en/blog/newsletter/confirm"],
    ["/en/criptico/archivo", "https://vennett.app/en/criptico/archive"],
    ["/en/criptico/baja?token=x", "https://vennett.app/en/criptico/unsubscribe?token=x"],
    ["/en/criptico/confirmar", "https://vennett.app/en/criptico/confirm"],
  ])("%s redirige con 308 al slug inglés canónico %s", (origen, destino) => {
    const r = pedir(origen);
    expect(r.status).toBe(308);
    expect(r.headers.get("location")).toBe(destino);
  });

  it.each(["/en", "/en/liga", "/en/how-it-works", "/en/learn/what-is-vennett", "/en/calculators/fire",
    "/en/screener", "/en/screener/low-pe-us-stocks",
    "/en/legal/cookies", "/en/blog", "/en/blog/un-articulo", "/en/criptico/3", "/en/criptico/archive",
    "/en/blog/newsletter/unsubscribe", "/en/mcp"])("%s no redirige", (ruta) => {
    const r = pedir(ruta);
    expect(r.status).toBe(200);
    expect(r.headers.get("location")).toBeNull();
  });
});

describe("proxy: CSP con nonce", () => {
  it("añade nonce y Content-Security-Policy-Report-Only en petición y respuesta en rutas no cacheables", () => {
    for (const ruta of ["/crear", "/cuenta/clave", "/entrar", "/blog/boletin/confirmar", "/criptico/confirmar"]) {
      const r = pedir(ruta);
      const nonce = r.headers.get("x-middleware-request-x-nonce");
      expect(nonce, ruta).toBeTruthy();
      expect(r.headers.get("content-security-policy-report-only"), ruta).toContain(`'nonce-${nonce}'`);
      expect(r.headers.get("x-middleware-request-content-security-policy-report-only"), ruta).toContain(`'nonce-${nonce}'`);
    }
  });

  it("en páginas públicas cacheables usa CSP Report-Only constante sin nonce, sin strict-dynamic, sin Vary Cookie ni cabeceras de nonce", () => {
    for (const ruta of ["/", "/en", "/calculadoras", "/en/calculators", "/legal/privacidad", "/blog/un-articulo", "/criptico", "/criptico/12", "/screener/acciones-per-bajo-eeuu"]) {
      const r = pedir(ruta, { ...EN, cookie: "vennett_locale=en" });
      const csp = r.headers.get("content-security-policy-report-only");
      expect(csp, ruta).toBeTruthy();
      expect(csp, ruta).not.toContain("'nonce-");
      expect(csp, ruta).not.toContain("'strict-dynamic'");
      expect(csp, ruta).toContain("script-src 'self' 'unsafe-inline'");
      expect(r.headers.get("content-security-policy"), ruta).toBeNull();
      expect(r.headers.get("x-middleware-request-x-nonce"), ruta).toBeNull();
      expect(r.headers.get("x-middleware-request-content-security-policy-report-only"), ruta).toBeNull();
      expect(r.headers.get("x-middleware-request-content-security-policy"), ruta).toBeNull();
      expect(r.headers.get("vary") ?? "", ruta).not.toContain("Cookie");
      expect(r.headers.get("vary") ?? "", ruta).not.toContain("Accept-Language");
      expect(r.headers.get("set-cookie"), ruta).toBeNull();
      expect(r.headers.get("x-middleware-request-x-vennett-idioma"), ruta).toBe(ruta === "/en" || ruta.startsWith("/en/") ? "en" : "es");
    }
  });

  it("la respuesta no lleva Content-Security-Policy exigida: Next dejaría los scripts sin nonce", () => {
    const r = pedir("/liga");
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
    for (const [ruta, destino] of [["/en", "/?_idioma=en"], ["/en/liga", "/liga?_idioma=en"], ["/en/legal/terms", "/legal/terminos?_idioma=en"],
      ["/en/learn/what-is-vennett", "/aprender/que-es-vennett?_idioma=en"], ["/en/sign-in", "/entrar"],
      ["/en/about-us", "/quienes-somos?_idioma=en"], ["/en/editorial-policy", "/politica-editorial?_idioma=en"],
      ["/en/calculators", "/calculadoras?_idioma=en"], ["/en/calculators/compound-interest", "/calculadoras/interes-compuesto?_idioma=en"],
      ["/en/screener", "/pantallas?_idioma=en"], ["/en/screener/low-pe-us-stocks", "/pantallas/acciones-per-bajo-eeuu?_idioma=en"],
      ["/en/mcp", "/mcp?_idioma=en"]]) {
      const r = pedir(ruta);
      expect(r.headers.get("x-middleware-rewrite"), ruta).toBe(`https://vennett.app${destino}`);
      expect(r.headers.get("x-middleware-request-x-vennett-idioma"), ruta).toBe("en");
      expect(r.headers.get("content-language"), ruta).toBe("en");
    }
  });

  it("sobrescribe _idioma si lo envía el visitante en rutas cacheables ES y EN", () => {
    const es = pedir("/legal/privacidad?_idioma=en");
    expect(es.headers.get("x-middleware-rewrite")).toBe("https://vennett.app/legal/privacidad");
    expect(es.headers.get("content-language")).toBe("es");

    const en = pedir("/en/legal/privacy?_idioma=es");
    expect(en.headers.get("x-middleware-rewrite")).toBe("https://vennett.app/legal/privacidad?_idioma=en");
    expect(en.headers.get("content-language")).toBe("en");

    const esQuery = pedir("/legal/privacidad?foo=1&_idioma=en");
    expect(esQuery.headers.get("x-middleware-rewrite")).toBe("https://vennett.app/legal/privacidad?foo=1");
  });

  it("la URL interna de cada página cacheable en ES y EN siempre es distinta", () => {
    const pares: [string, string][] = [
      ["/", "/en"],
      ["/como-funciona", "/en/how-it-works"],
      ["/quienes-somos", "/en/about-us"],
      ["/politica-editorial", "/en/editorial-policy"],
      ["/contacto", "/en/contact"],
      ["/mcp", "/en/mcp"],
      ["/legal/aviso", "/en/legal/notice"],
      ["/legal/privacidad", "/en/legal/privacy"],
      ["/legal/terminos", "/en/legal/terms"],
      ["/legal/cookies", "/en/legal/cookies"],
      ["/legal/borrar-cuenta", "/en/legal/delete-account"],
      ["/aprender", "/en/learn"],
      ["/aprender/que-es-vennett", "/en/learn/what-is-vennett"],
      ["/calculadoras", "/en/calculators"],
      ["/calculadoras/fire", "/en/calculators/fire"],
      ["/estrategias", "/en/strategies"],
      ["/estrategias/alpha-agente-ia", "/en/strategies/alpha-ai-agent"],
      ["/estrategias/estrategia-calidad", "/en/strategies/strategy-quality"],
      ["/screener", "/en/screener"],
      ["/screener/acciones-per-bajo-eeuu", "/en/screener/low-pe-us-stocks"],
      ["/blog", "/en/blog"],
      ["/blog/mi-articulo", "/en/blog/mi-articulo"],
      ["/criptico", "/en/criptico"],
      ["/criptico/archivo", "/en/criptico/archive"],
      ["/criptico/12", "/en/criptico/12"],
    ];
    const interna = (ruta: string) => {
      const rw = pedir(ruta).headers.get("x-middleware-rewrite");
      const u = new URL(rw ?? `https://vennett.app${ruta}`);
      return `${u.pathname}${u.search}`;
    };
    for (const [es, en] of pares) {
      expect(interna(es), `${es} vs ${en}`).not.toBe(interna(en));
    }
  });

  it("la URL pública /screener reescribe a la carpeta /pantallas sin cambiar la barra ni el idioma", () => {
    const r = pedir("/screener");
    expect(r.status).toBe(200);
    expect(r.headers.get("location")).toBeNull();
    expect(r.headers.get("x-middleware-rewrite")).toBe("https://vennett.app/pantallas");
    expect(r.headers.get("content-language")).toBe("es");
    const detalle = pedir("/screener/acciones-per-bajo-eeuu?fila=2");
    expect(detalle.headers.get("x-middleware-rewrite")).toBe("https://vennett.app/pantallas/acciones-per-bajo-eeuu?fila=2");
  });

  it("el idioma de la ruta gana a la cookie y al dispositivo", () => {
    const r = pedir("/en/liga", { cookie: "vennett_locale=es", "accept-language": "es-ES" });
    expect(r.headers.get("x-middleware-rewrite")).toBe("https://vennett.app/liga?_idioma=en");
    expect(r.headers.get("content-language")).toBe("en");
  });

  it("en inglés lo que no es una página pública con versión no se reescribe: blog y críptico tienen sus ficheros", () => {
    for (const ruta of ["/en/blog", "/en/blog/un-articulo", "/en/blog/newsletter/unsubscribe", "/en/criptico", "/en/criptico/3", "/en/criptico/archive", "/en/admin", "/en/asistentes"]) {
      const r = pedir(ruta);
      expect(r.headers.get("x-middleware-rewrite")).toBeNull();
      expect(r.headers.get("x-middleware-request-x-vennett-idioma")).toBe("en");
    }
  });
});

describe("proxy: versiones Markdown (.md)", () => {
  it.each([
    ["/calculadoras.md", "/md/calculadoras", "es"],
    ["/en/calculators.md", "/md/calculadoras", "en"],
    ["/calculadoras/interes-compuesto.md", "/md/calculadoras/interes-compuesto", "es"],
    ["/en/calculators/fire.md", "/md/calculadoras/fire", "en"],
    ["/aprender/que-es-vennett.md", "/md/aprender/que-es-vennett", "es"],
    ["/en/learn/reading-a-10-q.md", "/md/aprender/leer-un-10-q", "en"],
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
    expect(rEn.headers.get("location")).toBe("https://vennett.app/en/learn/what-is-vennett.md");

    const rViejoEn = pedir("/en/calculadoras/fire.md?x=1");
    expect(rViejoEn.status).toBe(308);
    expect(rViejoEn.headers.get("location")).toBe("https://vennett.app/en/calculators/fire.md?x=1");
  });

  it("no reescribe rutas .md fuera del conjunto público permitido", () => {
    for (const ruta of ["/cuenta.md", "/en/admin.md", "/liga.md"]) {
      expect(pedir(ruta).headers.get("x-middleware-rewrite")).toBeNull();
    }
  });
});

describe("proxy: Vary", () => {
  it("no varía por idioma ni cookie cuando la URL fija el idioma, un .md o llms.txt (la CDN los comparte)", () => {
    for (const ruta of ["/en/calculators/fire", "/calculadoras/fire.md", "/en/calculators/fire.md", "/llms.txt"]) {
      expect(pedir(ruta).headers.get("vary") ?? "", ruta).not.toContain("Cookie");
    }
  });
  it("sí varía en las rutas cuyo idioma sale del dispositivo", () => {
    expect(pedir("/crear", EN).headers.get("vary")).toContain("Accept-Language");
  });
});
