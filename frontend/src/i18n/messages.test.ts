import { createTranslator } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadMessages } from "./messages";

afterEach(() => {
  vi.doUnmock("../../../packages/textos/messages/es/common.json");
  vi.resetModules();
});

describe("loadMessages: reutilización entre peticiones", () => {
  it("devuelve el mismo objeto en llamadas repetidas del mismo idioma y ámbito", async () => {
    const primero = await loadMessages("es");
    const segundo = await loadMessages("es");
    expect(segundo).toBe(primero);
  });

  it("el ámbito blog trae sus claves y la firma, sin dominios ajenos", async () => {
    const mensajes = await loadMessages("es", "blog");
    expect(mensajes.blog_title).toBeTypeOf("string");
    expect(mensajes.firma_articulo).toBeTypeOf("string");
    expect(mensajes.learn_title).toBeUndefined();
  });

  it("el ámbito criptico trae sus claves sin dominios ajenos", async () => {
    const mensajes = await loadMessages("es", "criptico");
    expect(mensajes.cr_imagen_numero).toBeTypeOf("string");
    expect(mensajes.learn_title).toBeUndefined();
  });

  it("un fallo de carga no se queda guardado: la siguiente llamada reintenta", async () => {
    let fallos = 0;
    vi.doMock("../../../packages/textos/messages/es/common.json", () => ({
      default: new Proxy({}, {
        has(objetivo, propiedad) {
          if (propiedad === "firma_articulo") {
            fallos += 1;
            if (fallos === 1) throw new Error("fallo de carga");
            return true;
          }
          return Reflect.has(objetivo, propiedad);
        },
        get(objetivo, propiedad) {
          if (propiedad === "firma_articulo") return "Firma de prueba";
          return Reflect.get(objetivo, propiedad);
        },
      }),
    }));
    vi.resetModules();
    const fresco = await import("./messages");
    await expect(fresco.loadMessages("es", "blog")).rejects.toThrow("fallo de carga");
    const mensajes = await fresco.loadMessages("es", "blog");
    expect(mensajes.firma_articulo).toBe("Firma de prueba");
  });

  it("el objeto compartido se puede congelar sin romper a quien lo lee", async () => {
    const mensajes = await loadMessages("es", "blog");
    Object.freeze(mensajes);
    const t = createTranslator({ locale: "es", messages: { blog: mensajes }, namespace: "blog" }) as unknown as (clave: string) => string;
    expect(t("blog_title")).toBeTypeOf("string");
    expect(await loadMessages("es", "blog")).toBe(mensajes);
  });
});
