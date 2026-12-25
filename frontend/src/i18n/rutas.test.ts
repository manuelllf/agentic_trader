import { describe, expect, it } from "vitest";
import { esRutaTraducible, quitarIdioma, rutaCanonicaEnIngles, rutaCanonicaScreener, rutaEnIdioma, rutaEnIngles, urlsDeIdiomas } from "./rutas";

describe("quitarIdioma", () => {
  it.each([
    ["/en", "/"], ["/en/liga", "/liga"], ["/en/mcp", "/mcp"],
    ["/en/how-it-works", "/como-funciona"], ["/en/sign-in", "/entrar"], ["/en/sign-up", "/registrar"],
    ["/en/recover", "/recuperar"], ["/en/about-us", "/quienes-somos"], ["/en/editorial-policy", "/politica-editorial"],
    ["/en/learn", "/aprender"], ["/en/learn/what-is-vennett", "/aprender/que-es-vennett"],
    ["/en/strategies", "/estrategias"], ["/en/strategies/alpha-ai-agent", "/estrategias/alpha-agente-ia"],
    ["/en/strategies/strategy-quality", "/estrategias/estrategia-calidad"],
    ["/en/calculators", "/calculadoras"], ["/en/calculators/compound-interest", "/calculadoras/interes-compuesto"],
    ["/en/calculators/annualized-return", "/calculadoras/rentabilidad-anualizada"],
    ["/en/screener", "/screener"], ["/en/screener/low-pe-us-stocks", "/screener/acciones-per-bajo-eeuu"],
    ["/en/legal/terms", "/legal/terminos"], ["/en/legal/cookies", "/legal/cookies"],
    ["/en/legal/delete-account", "/legal/borrar-cuenta"],
    ["/en/blog/newsletter", "/blog/boletin"], ["/en/blog/newsletter/unsubscribe", "/blog/boletin/baja"],
    ["/en/criptico/archive", "/criptico/archivo"], ["/en/criptico/unsubscribe", "/criptico/baja"],
    ["/en/criptico/confirm", "/criptico/confirmar"], ["/en/blog/mi-articulo", "/blog/mi-articulo"],
    ["/en/aprender/uno", "/aprender/uno"], ["/en/calculadoras/fire", "/calculadoras/fire"],
    ["/en/como-funciona", "/como-funciona"], ["/en/criptico/archivo", "/criptico/archivo"],
    ["/", "/"], ["/liga", "/liga"], ["/entrar", "/entrar"], ["/english", "/english"], ["/en-curso", "/en-curso"],
  ])("%s queda como %s", (ruta, esperado) => {
    expect(quitarIdioma(ruta)).toBe(esperado);
  });
});

describe("rutaEnIngles", () => {
  it.each([
    ["/", "/en"], ["/liga", "/en/liga"], ["/como-funciona", "/en/how-it-works"], ["/entrar", "/en/sign-in"],
    ["/registrar", "/en/sign-up"], ["/recuperar", "/en/recover"], ["/quienes-somos", "/en/about-us"],
    ["/politica-editorial", "/en/editorial-policy"], ["/contacto", "/en/contact"], ["/aprender", "/en/learn"],
    ["/aprender/que-es-vennett", "/en/learn/what-is-vennett"],
    ["/estrategias/omega-caidas-fuertes", "/en/strategies/omega-sharp-drops"],
    ["/calculadoras/ahorro-mensual-objetivo", "/en/calculators/monthly-savings-goal"],
    ["/screener", "/en/screener"], ["/screener/acciones-per-bajo-eeuu", "/en/screener/low-pe-us-stocks"],
    ["/legal/privacidad", "/en/legal/privacy"], ["/legal/cookies", "/en/legal/cookies"],
    ["/blog/boletin/baja", "/en/blog/newsletter/unsubscribe"],
    ["/blog/boletin/confirmar", "/en/blog/newsletter/confirm"],
    ["/criptico/archivo", "/en/criptico/archive"], ["/criptico/baja", "/en/criptico/unsubscribe"],
    ["/criptico/confirmar", "/en/criptico/confirm"],
    ["/aprender/leer-un-10-q.md", "/en/learn/reading-a-10-q.md"],
    ["/en/learn/what-is-vennett", "/en/learn/what-is-vennett"],
    ["/en/aprender/que-es-vennett", "/en/learn/what-is-vennett"],
    ["/en/blog/mi-articulo", "/en/blog/mi-articulo"],
  ])("%s pasa a %s", (ruta, esperado) => {
    expect(rutaEnIngles(ruta)).toBe(esperado);
  });
});

describe("esRutaTraducible", () => {
  it.each([
    "/", "/en", "/liga", "/en/liga", "/liga/", "/como-funciona", "/en/how-it-works", "/entrar", "/en/sign-in",
    "/registrar", "/en/sign-up", "/recuperar", "/en/recover", "/aprender", "/en/learn",
    "/aprender/crear-tu-estrategia", "/en/learn/create-your-strategy", "/en/aprender/crear-tu-estrategia",
    "/aprender/leer-un-10-q", "/en/learn/reading-a-10-q", "/legal/aviso", "/en/legal/notice",
    "/en/legal/terms", "/en/legal/cookies", "/en/legal/delete-account", "/quienes-somos", "/en/about-us",
    "/en/quienes-somos", "/politica-editorial", "/en/editorial-policy", "/en/politica-editorial",
    "/estrategias", "/en/strategies", "/estrategias/alpha-agente-ia", "/en/strategies/alpha-ai-agent",
    "/en/estrategias/omega-caidas-fuertes", "/estrategias/estrategia-calidad", "/en/strategies/strategy-quality",
    "/calculadoras", "/en/calculators", "/calculadoras/interes-compuesto", "/en/calculators/compound-interest",
    "/en/calculadoras/interes-compuesto", "/calculadoras/ahorro-mensual-objetivo", "/en/calculators/monthly-savings-goal",
    "/calculadoras/fire", "/en/calculators/fire", "/calculadoras/comisiones-fondos", "/en/calculators/fund-fees",
    "/calculadoras/rentabilidad-anualizada", "/en/calculators/annualized-return",
    "/calculadoras/activos", "/en/calculators/assets", "/en/calculadoras/activos",
    "/screener", "/en/screener", "/screener/acciones-per-bajo-eeuu", "/en/screener/low-pe-us-stocks",
    "/mcp", "/en/mcp", "/contacto", "/en/contact",
  ])("%s tiene versión en cada idioma", (ruta) => {
    expect(esRutaTraducible(ruta)).toBe(true);
  });

  it.each([
    "/cuenta", "/en/cuenta", "/mias", "/crear", "/crear/1", "/privadas/2", "/ficha/abc", "/admin", "/en/admin",
    "/auth/callback", "/confirmar", "/restablecer", "/completar", "/muestrario", "/legal", "/aprender/uno/dos",
    "/blog", "/en/blog", "/criptico", "/criptico/archivo", "/en/criptico/archivo", "/en/criptico/archive",
    "/premio/estrategia", "/api/x", "/en/en/liga", "/estrategias/alpha-agente-ia/dos",
    "/calculadoras/otra", "/en/calculadoras/otra", "/en/calculators/otra", "/calculadoras/fire/extra",
    "/asistentes", "/en/assistants", "/assistants",
  ])("%s no la tiene", (ruta) => {
    expect(esRutaTraducible(ruta)).toBe(false);
  });
});

describe("rutaCanonicaEnIngles", () => {
  it.each([
    ["/en/como-funciona", "/en/how-it-works"],
    ["/en/aprender/que-es-vennett", "/en/learn/what-is-vennett"],
    ["/en/estrategias/alpha-agente-ia", "/en/strategies/alpha-ai-agent"],
    ["/en/calculadoras/interes-compuesto", "/en/calculators/compound-interest"],
    ["/en/legal/aviso", "/en/legal/notice"],
    ["/en/blog/boletin/baja", "/en/blog/newsletter/unsubscribe"],
    ["/en/criptico/archivo", "/en/criptico/archive"],
    ["/en/criptico/baja", "/en/criptico/unsubscribe"],
    ["/en/criptico/confirmar", "/en/criptico/confirm"],
    ["/en/aprender/leer-un-10-q.md", "/en/learn/reading-a-10-q.md"],
  ] as const)("%s se canoniza a %s", (ruta, esperado) => {
    expect(rutaCanonicaEnIngles(ruta)).toBe(esperado);
  });

  it.each([
    "/en", "/en/liga", "/en/how-it-works", "/en/learn/what-is-vennett", "/en/calculators/fire",
    "/en/legal/cookies", "/en/blog", "/en/blog/mi-articulo", "/en/criptico/3", "/en/criptico/archive",
    "/en/blog/newsletter/unsubscribe", "/en/mcp",
  ])("%s ya es canónica o no se toca", (ruta) => {
    expect(rutaCanonicaEnIngles(ruta)).toBeNull();
  });
});

describe("rutaCanonicaScreener", () => {
  it("un slug en inglés bajo /screener/ se canoniza al español", () => {
    expect(rutaCanonicaScreener("/screener/low-pe-us-stocks")).toBe("/screener/acciones-per-bajo-eeuu");
    expect(rutaCanonicaScreener("/screener/top-rated-sp500-stocks")).toBe("/screener/mejores-sp500");
  });

  it("un slug español, el índice y otras rutas no se tocan", () => {
    expect(rutaCanonicaScreener("/screener/acciones-per-bajo-eeuu")).toBeNull();
    expect(rutaCanonicaScreener("/screener")).toBeNull();
    expect(rutaCanonicaScreener("/screener/no-existe")).toBeNull();
    expect(rutaCanonicaScreener("/en/screener/low-pe-us-stocks")).toBeNull();
    expect(rutaCanonicaScreener("/liga")).toBeNull();
  });
});

describe("rutaEnIdioma", () => {
  it("en inglés añade /en a las públicas, traduce los slugs y conserva query y fragmento", () => {
    expect(rutaEnIdioma("/liga", "en")).toBe("/en/liga");
    expect(rutaEnIdioma("/", "en")).toBe("/en");
    expect(rutaEnIdioma("/liga?vista=tabla", "en")).toBe("/en/liga?vista=tabla");
    expect(rutaEnIdioma("/entrar?next=/crear", "en")).toBe("/en/sign-in?next=/crear");
    expect(rutaEnIdioma("/legal/terminos#a", "en")).toBe("/en/legal/terms#a");
    expect(rutaEnIdioma("/aprender/que-es-vennett", "en")).toBe("/en/learn/what-is-vennett");
    expect(rutaEnIdioma("/calculadoras/interes-compuesto", "en")).toBe("/en/calculators/compound-interest");
    expect(rutaEnIdioma("/estrategias/estrategia-calidad", "en")).toBe("/en/strategies/strategy-quality");
    expect(rutaEnIdioma("/como-funciona", "en")).toBe("/en/how-it-works");
    expect(rutaEnIdioma("/mcp", "en")).toBe("/en/mcp");
    expect(rutaEnIdioma("/mcp?v=1#conectar", "en")).toBe("/en/mcp?v=1#conectar");
    expect(rutaEnIdioma("/en/mcp", "en")).toBe("/en/mcp");
  });

  it("en español quita el prefijo y devuelve la ruta española", () => {
    expect(rutaEnIdioma("/en/liga", "es")).toBe("/liga");
    expect(rutaEnIdioma("/en", "es")).toBe("/");
    expect(rutaEnIdioma("/en/sign-in?next=/crear", "es")).toBe("/entrar?next=/crear");
    expect(rutaEnIdioma("/en/learn/what-is-vennett", "es")).toBe("/aprender/que-es-vennett");
    expect(rutaEnIdioma("/en/calculators/compound-interest", "es")).toBe("/calculadoras/interes-compuesto");
    expect(rutaEnIdioma("/en/strategies/alpha-ai-agent", "es")).toBe("/estrategias/alpha-agente-ia");
    expect(rutaEnIdioma("/en/legal/terms", "es")).toBe("/legal/terminos");
    expect(rutaEnIdioma("/en/como-funciona", "es")).toBe("/como-funciona");
    expect(rutaEnIdioma("/en/mcp", "es")).toBe("/mcp");
  });

  it("no toca lo que no es una página pública traducible", () => {
    for (const href of ["/crear", "/mias", "/cuenta/plan", "/ficha/1", "#derechos", "https://x.test/liga",
      "mailto:a@b.c", "/en/blog"]) {
      expect(rutaEnIdioma(href, "en")).toBe(href);
    }
  });

  it("el blog y el críptico llevan su versión en cada idioma, con sus slugs propios", () => {
    expect(rutaEnIdioma("/blog", "en")).toBe("/en/blog");
    expect(rutaEnIdioma("/blog/nuestra-historia", "en")).toBe("/en/blog/nuestra-historia");
    expect(rutaEnIdioma("/blog/boletin", "en")).toBe("/en/blog/newsletter");
    expect(rutaEnIdioma("/blog/boletin/baja?token=x", "en")).toBe("/en/blog/newsletter/unsubscribe?token=x");
    expect(rutaEnIdioma("/criptico", "en")).toBe("/en/criptico");
    expect(rutaEnIdioma("/criptico/12", "en")).toBe("/en/criptico/12");
    expect(rutaEnIdioma("/criptico/archivo", "en")).toBe("/en/criptico/archive");
    expect(rutaEnIdioma("/criptico/baja?token=x", "en")).toBe("/en/criptico/unsubscribe?token=x");
    expect(rutaEnIdioma("/criptico/confirmar?token=x", "en")).toBe("/en/criptico/confirm?token=x");
  });

  it("en español el blog y el críptico quitan el prefijo y recuperan su slug", () => {
    expect(rutaEnIdioma("/en/blog", "es")).toBe("/blog");
    expect(rutaEnIdioma("/en/blog/nuestra-historia", "es")).toBe("/blog/nuestra-historia");
    expect(rutaEnIdioma("/en/blog/newsletter/unsubscribe?token=x", "es")).toBe("/blog/boletin/baja?token=x");
    expect(rutaEnIdioma("/en/criptico/12", "es")).toBe("/criptico/12");
    expect(rutaEnIdioma("/en/criptico/archive", "es")).toBe("/criptico/archivo");
    expect(rutaEnIdioma("/en/criptico", "en")).toBe("/en/criptico");
  });

  it("una ruta que ya está en inglés no se duplica", () => {
    expect(rutaEnIdioma("/en/liga", "en")).toBe("/en/liga");
    expect(rutaEnIdioma("/en/learn/what-is-vennett", "en")).toBe("/en/learn/what-is-vennett");
  });
});

describe("urlsDeIdiomas", () => {
  it("da las dos versiones absolutas, desde cualquiera de las dos", () => {
    const esperado = { es: "https://vennett.app/liga", en: "https://vennett.app/en/liga" };
    expect(urlsDeIdiomas("https://vennett.app", "/liga")).toEqual(esperado);
    expect(urlsDeIdiomas("https://vennett.app", "/en/liga")).toEqual(esperado);
    expect(urlsDeIdiomas("https://vennett.app", "/")).toEqual({ es: "https://vennett.app/", en: "https://vennett.app/en" });
  });

  it("traduce guías, estrategias, calculadoras y legales", () => {
    expect(urlsDeIdiomas("https://vennett.app", "/aprender/que-es-vennett")).toEqual({
      es: "https://vennett.app/aprender/que-es-vennett", en: "https://vennett.app/en/learn/what-is-vennett",
    });
    expect(urlsDeIdiomas("https://vennett.app", "/estrategias/lambda-puntuacion")).toEqual({
      es: "https://vennett.app/estrategias/lambda-puntuacion", en: "https://vennett.app/en/strategies/lambda-score",
    });
    expect(urlsDeIdiomas("https://vennett.app", "/calculadoras/comisiones-fondos")).toEqual({
      es: "https://vennett.app/calculadoras/comisiones-fondos", en: "https://vennett.app/en/calculators/fund-fees",
    });
    expect(urlsDeIdiomas("https://vennett.app", "/legal/aviso")).toEqual({
      es: "https://vennett.app/legal/aviso", en: "https://vennett.app/en/legal/notice",
    });
    expect(urlsDeIdiomas("https://vennett.app", "/en/learn/what-is-vennett").es).toBe("https://vennett.app/aprender/que-es-vennett");
  });

  it("comparte el slug /mcp en los dos idiomas", () => {
    const esperado = { es: "https://vennett.app/mcp", en: "https://vennett.app/en/mcp" };
    expect(urlsDeIdiomas("https://vennett.app", "/mcp")).toEqual(esperado);
    expect(urlsDeIdiomas("https://vennett.app", "/en/mcp")).toEqual(esperado);
  });
});

describe("pantallas", () => {
  it.each([
    ["/screener", "/en/screener"],
    ["/screener/acciones-per-bajo-eeuu", "/en/screener/low-pe-us-stocks"],
    ["/screener/alta-rentabilidad-baja-deuda", "/en/screener/high-roe-low-debt-us-stocks"],
    ["/screener/mas-usadas-estrategias-vennett", "/en/screener/most-used-stocks-in-vennett-strategies"],
  ])("%s tiene pareja en inglés en %s", (es, en) => {
    expect(rutaEnIngles(es)).toBe(en);
    expect(quitarIdioma(en)).toBe(es);
    expect(esRutaTraducible(es)).toBe(true);
    expect(esRutaTraducible(en)).toBe(true);
    expect(urlsDeIdiomas("https://vennett.app", es)).toEqual({
      es: `https://vennett.app${es}`, en: `https://vennett.app${en}`,
    });
  });
});
