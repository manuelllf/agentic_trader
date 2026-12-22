import { describe, expect, it } from "vitest";
import { urlWeb } from "./urlWeb";

describe("urlWeb", () => {
  it("en español deja la ruta tal cual y la portada en la raíz", () => {
    expect(urlWeb("https://vennett.app", "es", "/")).toBe("https://vennett.app");
    expect(urlWeb("https://vennett.app/", "es", "/blog")).toBe("https://vennett.app/blog");
    expect(urlWeb("https://vennett.app", "es", "/politica-editorial"))
      .toBe("https://vennett.app/politica-editorial");
  });

  it("en inglés pone /en delante y traduce la política editorial", () => {
    expect(urlWeb("https://vennett.app", "en", "/")).toBe("https://vennett.app/en");
    expect(urlWeb("https://vennett.app/", "en", "/blog")).toBe("https://vennett.app/en/blog");
    expect(urlWeb("https://vennett.app", "en", "/criptico")).toBe("https://vennett.app/en/criptico");
    expect(urlWeb("https://vennett.app", "en", "/politica-editorial"))
      .toBe("https://vennett.app/en/editorial-policy");
  });
});
