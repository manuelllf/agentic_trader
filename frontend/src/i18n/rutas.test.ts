import { describe, expect, it } from "vitest";
import { esRutaTraducible, quitarIdioma, rutaEnIdioma, urlsDeIdiomas } from "./rutas";

describe("quitarIdioma", () => {
  it.each([
    ["/en", "/"], ["/en/liga", "/liga"], ["/en/aprender/uno", "/aprender/uno"],
    ["/en/assistants", "/asistentes"],
    ["/", "/"], ["/liga", "/liga"], ["/entrar", "/entrar"], ["/english", "/english"], ["/en-curso", "/en-curso"],
  ])("%s queda como %s", (ruta, esperado) => {
    expect(quitarIdioma(ruta)).toBe(esperado);
  });
});

describe("esRutaTraducible", () => {
  it.each([
    "/", "/en", "/liga", "/en/liga", "/liga/", "/como-funciona", "/entrar", "/registrar",
    "/recuperar", "/aprender", "/aprender/crear-tu-estrategia", "/aprender/leer-un-10-q", "/legal/aviso",
    "/en/legal/cookies", "/quienes-somos", "/en/quienes-somos", "/politica-editorial",
    "/en/politica-editorial", "/estrategias", "/en/estrategias", "/estrategias/alpha-agente-ia",
    "/en/estrategias/omega-caidas-fuertes",
    "/calculadoras", "/en/calculadoras",
    "/calculadoras/interes-compuesto", "/en/calculadoras/interes-compuesto",
    "/calculadoras/ahorro-mensual-objetivo", "/en/calculadoras/ahorro-mensual-objetivo",
    "/calculadoras/fire", "/en/calculadoras/fire",
    "/calculadoras/comisiones-fondos", "/en/calculadoras/comisiones-fondos",
    "/calculadoras/rentabilidad-anualizada", "/en/calculadoras/rentabilidad-anualizada",
    "/calculadoras/activos", "/en/calculadoras/activos",
    "/asistentes", "/en/assistants",
  ])("%s tiene versión en cada idioma", (ruta) => {
    expect(esRutaTraducible(ruta)).toBe(true);
  });

  it.each([
    "/cuenta", "/en/cuenta", "/mias", "/crear", "/crear/1", "/privadas/2", "/ficha/abc", "/admin", "/en/admin",
    "/auth/callback", "/confirmar", "/restablecer", "/completar", "/muestrario", "/legal", "/aprender/uno/dos",
    "/blog", "/en/blog", "/criptico", "/criptico/archivo", "/en/criptico/archivo", "/premio/estrategia", "/api/x", "/en/en/liga",
    "/estrategias/alpha-agente-ia/dos",
    "/calculadoras/otra", "/en/calculadoras/otra", "/calculadoras/fire/extra",
    "/en/asistentes", "/assistants",
  ])("%s no la tiene", (ruta) => {
    expect(esRutaTraducible(ruta)).toBe(false);
  });
});

describe("rutaEnIdioma", () => {
  it("en inglés añade /en a las públicas y conserva query y fragmento", () => {
    expect(rutaEnIdioma("/liga", "en")).toBe("/en/liga");
    expect(rutaEnIdioma("/", "en")).toBe("/en");
    expect(rutaEnIdioma("/liga?vista=tabla", "en")).toBe("/en/liga?vista=tabla");
    expect(rutaEnIdioma("/entrar?next=/crear", "en")).toBe("/en/entrar?next=/crear");
    expect(rutaEnIdioma("/legal/privacidad#derechos", "en")).toBe("/en/legal/privacidad#derechos");
    expect(rutaEnIdioma("/aprender/que-es-la-liga", "en")).toBe("/en/aprender/que-es-la-liga");
    expect(rutaEnIdioma("/asistentes", "en")).toBe("/en/assistants");
    expect(rutaEnIdioma("/asistentes?v=1#conectar", "en")).toBe("/en/assistants?v=1#conectar");
    expect(rutaEnIdioma("/en/assistants", "en")).toBe("/en/assistants");
  });

  it("en español quita el prefijo", () => {
    expect(rutaEnIdioma("/en/liga", "es")).toBe("/liga");
    expect(rutaEnIdioma("/en", "es")).toBe("/");
    expect(rutaEnIdioma("/en/entrar?next=/crear", "es")).toBe("/entrar?next=/crear");
    expect(rutaEnIdioma("/en/assistants", "es")).toBe("/asistentes");
  });

  it("no toca lo que no es una página pública traducible", () => {
    for (const href of ["/crear", "/mias", "/cuenta/plan", "/ficha/1", "#derechos", "https://x.test/liga",
      "mailto:a@b.c", "/en/blog", "/blog/uno", "/criptico/3"]) {
      expect(rutaEnIdioma(href, "en")).toBe(href);
    }
  });

  it("una ruta que ya está en inglés no se duplica", () => {
    expect(rutaEnIdioma("/en/liga", "en")).toBe("/en/liga");
  });
});

describe("urlsDeIdiomas", () => {
  it("da las dos versiones absolutas, desde cualquiera de las dos", () => {
    const esperado = { es: "https://vennett.app/liga", en: "https://vennett.app/en/liga" };
    expect(urlsDeIdiomas("https://vennett.app", "/liga")).toEqual(esperado);
    expect(urlsDeIdiomas("https://vennett.app", "/en/liga")).toEqual(esperado);
    expect(urlsDeIdiomas("https://vennett.app", "/")).toEqual({ es: "https://vennett.app/", en: "https://vennett.app/en" });
  });

  it("respeta el slug inglés propio de asistentes", () => {
    const esperado = { es: "https://vennett.app/asistentes", en: "https://vennett.app/en/assistants" };
    expect(urlsDeIdiomas("https://vennett.app", "/asistentes")).toEqual(esperado);
    expect(urlsDeIdiomas("https://vennett.app", "/en/assistants")).toEqual(esperado);
  });
});
