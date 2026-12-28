import { describe, expect, it } from "vitest";
import { aplicarTema, atributoSinSesion, atributoTema, SCRIPT_TEMA_RUTA, temaDeRuta } from "./temaRuta";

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

  it("deja las pantallas de dentro según la sesión y solo el panel en modo del sistema", () => {
    const segun = [
      "/cuenta/asistentes", "/cuenta/clave", "/crear", "/crear/1", "/mias",
      "/privadas", "/privadas/1", "/en/mias",
    ];
    for (const ruta of segun) {
      expect(temaDeRuta(ruta), ruta).toBe("segunSesion");
      expect(atributoTema(ruta, false), ruta).toBe("light");
      expect(atributoTema(ruta, true), ruta).toBeNull();
    }
    for (const ruta of ["/admin", "/admin/liga/ajustes"]) {
      expect(temaDeRuta(ruta), ruta).toBe("sistema");
      expect(atributoTema(ruta, false), ruta).toBeNull();
      expect(atributoTema(ruta, true), ruta).toBeNull();
    }
  });

  it("Cuenta sin sesión sigue al sistema, como la app", () => {
    for (const ruta of ["/cuenta", "/cuenta/", "/en/cuenta"]) {
      expect(atributoTema(ruta, false), ruta).toBeNull();
      expect(atributoTema(ruta, true), ruta).toBeNull();
    }
  });

  it("marca sin sesión solo las rutas según sesión y sin sesión (fondo de portada)", () => {
    for (const ruta of ["/liga", "/ficha/1", "/cuenta", "/crear", "/mias", "/privadas", "/privadas/1"]) {
      expect(atributoSinSesion(ruta, false), ruta).toBe(true);
      expect(atributoSinSesion(ruta, true), ruta).toBe(false);
    }
    // Lo público siempre claro no lleva la marca: su fondo ya lo cubre marco-publico por su cabecera.
    for (const ruta of ["/", "/entrar", "/admin", "/en/liga"]) {
      expect(atributoSinSesion(ruta, false), ruta).toBe(ruta === "/en/liga");
    }
  });

  it("trata lo desconocido (la 404) como público y tolera la barra final", () => {
    expect(temaDeRuta("/no-existe")).toBe("claro");
    expect(temaDeRuta("/entrar/")).toBe("claro");
    expect(temaDeRuta("/cuenta/")).toBe("segunSesion");
    expect(atributoTema("/mcp", true)).toBe("light");
  });

  it("el script de arranque lleva la misma regla", () => {
    for (const trozo of ["/admin", "/cuenta", "/crear", "/mias", "/privadas", "/ficha", "liguilla-sesion", 'setAttribute("data-theme","light")', "data-sin-sesion"]) {
      expect(SCRIPT_TEMA_RUTA).toContain(trozo);
    }
  });

  it("el script marca la barra contraída antes de pintar solo en rutas con lateral", () => {
    const ejecutar = (pathname: string, barra: string | null, bloquearBarra = false) => {
      const atributos = new Map<string, string>();
      const documento = {
        documentElement: {
          setAttribute: (k: string, v: string) => atributos.set(k, v),
          removeAttribute: (k: string) => atributos.delete(k),
        },
      };
      const originalDoc = globalThis.document;
      const originalLoc = globalThis.location;
      const originalStorage = globalThis.localStorage;
      Object.defineProperty(globalThis, "document", { value: documento, configurable: true });
      Object.defineProperty(globalThis, "location", { value: { pathname }, configurable: true });
      Object.defineProperty(globalThis, "localStorage", {
        value: {
          getItem: (k: string) => {
            if (bloquearBarra && k === "liga-barra") throw new Error("bloqueado");
            return k === "liga-barra" ? barra : null;
          },
        },
        configurable: true,
      });
      try {
        new Function(SCRIPT_TEMA_RUTA)();
        return atributos;
      } finally {
        Object.defineProperty(globalThis, "document", { value: originalDoc, configurable: true });
        Object.defineProperty(globalThis, "location", { value: originalLoc, configurable: true });
        Object.defineProperty(globalThis, "localStorage", { value: originalStorage, configurable: true });
      }
    };
    for (const ruta of ["/cuenta", "/en/cuenta", "/cuenta/"]) {
      expect(ejecutar(ruta, null).has("data-theme"), ruta).toBe(false);
      expect(ejecutar(ruta, null).has("data-sin-sesion"), ruta).toBe(true);
    }
    expect(ejecutar("/mias", null).get("data-theme")).toBe("light");
    expect(ejecutar("/liga", "contraida").get("data-barra")).toBe("contraida");
    expect(ejecutar("/en/mias", "contraida").get("data-barra")).toBe("contraida");
    expect(ejecutar("/estrategias", "contraida").has("data-barra")).toBe(false);
    expect(ejecutar("/liga", "abierta").has("data-barra")).toBe(false);
    const bloqueado = ejecutar("/liga", "contraida", true);
    expect(bloqueado.has("data-barra")).toBe(false);
    expect(bloqueado.get("data-theme")).toBe("light");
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
      expect(atributos.has("data-sin-sesion")).toBe(false);
      expect(metas[0].media).toBe("all");
      expect(metas[1].media).toBe("not all");

      aplicarTema("/crear", false);
      expect(atributos.get("data-theme")).toBe("light");
      expect(atributos.has("data-sin-sesion")).toBe(true);

      aplicarTema("/cuenta", false);
      expect(atributos.has("data-theme")).toBe(false);
      expect(atributos.has("data-sin-sesion")).toBe(true);
      expect(metas[1].media).toBe("(prefers-color-scheme: dark)");

      aplicarTema("/cuenta", true);
      expect(atributos.has("data-theme")).toBe(false);
      expect(atributos.has("data-sin-sesion")).toBe(false);
      expect(metas[0].media).toBe("(prefers-color-scheme: light)");
      expect(metas[1].media).toBe("(prefers-color-scheme: dark)");
    } finally {
      Object.defineProperty(globalThis, "document", { value: original, configurable: true });
    }
  });
});
