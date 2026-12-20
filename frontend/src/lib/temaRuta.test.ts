import { describe, expect, it } from "vitest";
import { aplicarTema, atributoTema, SCRIPT_TEMA_RUTA, temaDeRuta } from "./temaRuta";

describe("temaDeRuta", () => {
  it("fuerza claro en las públicas, en español y en inglés", () => {
    const publicas = [
      "/", "/en", "/como-funciona", "/en/how-it-works", "/aprender", "/aprender/que-es-mcp", "/en/learn/what-is-mcp",
      "/estrategias", "/estrategias/valor", "/calculadoras", "/calculadoras/fire", "/en/calculators/assets",
      "/blog", "/blog/un-articulo", "/en/blog", "/criptico", "/criptico/3", "/criptico/archivo",
      "/legal/aviso", "/legal/privacidad", "/quienes-somos", "/politica-editorial", "/mcp", "/en/mcp", "/muestrario",
    ];
    for (const ruta of publicas) expect(temaDeRuta(ruta), ruta).toBe("claro");
  });

  it("fuerza claro en los accesos y trámites", () => {
    const accesos = [
      "/entrar", "/registrar", "/recuperar", "/restablecer", "/cambiar-clave", "/confirmar",
      "/completar", "/avisos-alta", "/auth/callback", "/oauth/consent", "/en/sign-in", "/en/sign-up",
    ];
    for (const ruta of accesos) expect(temaDeRuta(ruta), ruta).toBe("claro");
  });

  it("deja la clasificación y la ficha según la sesión", () => {
    for (const ruta of ["/liga", "/en/liga", "/ficha/123", "/en/ficha/123"]) {
      expect(temaDeRuta(ruta), ruta).toBe("segunSesion");
      expect(atributoTema(ruta, false), ruta).toBe("light");
      expect(atributoTema(ruta, true), ruta).toBeNull();
    }
  });

  it("deja dentro de la cuenta y el panel en modo del sistema, con o sin sesión", () => {
    const dentro = [
      "/cuenta", "/cuenta/asistentes", "/cuenta/clave", "/crear", "/crear/1", "/mias",
      "/privadas", "/privadas/1", "/admin", "/admin/liga/ajustes",
    ];
    for (const ruta of dentro) {
      expect(temaDeRuta(ruta), ruta).toBe("sistema");
      expect(atributoTema(ruta, false), ruta).toBeNull();
      expect(atributoTema(ruta, true), ruta).toBeNull();
    }
  });

  it("trata lo desconocido (la 404) como público y tolera la barra final", () => {
    expect(temaDeRuta("/no-existe")).toBe("claro");
    expect(temaDeRuta("/entrar/")).toBe("claro");
    expect(temaDeRuta("/cuenta/")).toBe("sistema");
    expect(atributoTema("/mcp", true)).toBe("light");
  });

  it("el script de arranque lleva la misma regla", () => {
    for (const trozo of ["/cuenta", "/ficha", "liguilla-sesion", 'setAttribute("data-theme","light")']) {
      expect(SCRIPT_TEMA_RUTA).toContain(trozo);
    }
  });
});

describe("aplicarTema", () => {
  it("sella, quita el sello y ajusta la barra del navegador", () => {
    const metas = [
      { media: "(prefers-color-scheme: light)", dataset: {} },
      { media: "(prefers-color-scheme: dark)", dataset: {} },
    ] as unknown as HTMLMetaElement[];
    const atributos = new Map<string, string>();
    const documento = {
      documentElement: {
        setAttribute: (k: string, v: string) => atributos.set(k, v),
        removeAttribute: (k: string) => atributos.delete(k),
      },
      querySelectorAll: () => metas,
    };
    const original = globalThis.document;
    Object.defineProperty(globalThis, "document", { value: documento, configurable: true });
    try {
      aplicarTema("/entrar", false);
      expect(atributos.get("data-theme")).toBe("light");
      expect(metas[0].media).toBe("all");
      expect(metas[1].media).toBe("not all");

      aplicarTema("/cuenta", true);
      expect(atributos.has("data-theme")).toBe(false);
      expect(metas[0].media).toBe("(prefers-color-scheme: light)");
      expect(metas[1].media).toBe("(prefers-color-scheme: dark)");
    } finally {
      Object.defineProperty(globalThis, "document", { value: original, configurable: true });
    }
  });
});
