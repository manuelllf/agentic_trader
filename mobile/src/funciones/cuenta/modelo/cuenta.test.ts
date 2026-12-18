import { describe, expect, it } from "vitest";
import { aliasLimpio, claveValida, comentarioListo, correoOculto, requisitosClave } from "./cuenta";

describe("claveValida", () => {
  it("pide ocho caracteres, una mayúscula y un símbolo", () => {
    expect(claveValida("Abcdef1!")).toBe(true);
    expect(claveValida("abcdefg1!")).toBe(false);
    expect(claveValida("Abcdefgh1")).toBe(false);
    expect(claveValida("Abc!")).toBe(false);
  });

  it("cuenta lo que pide cada requisito por separado", () => {
    expect(requisitosClave("ábcdefgh")).toEqual({ longitud: true, mayuscula: false, simbolo: false });
  });
});

describe("correoOculto", () => {
  it("deja la primera letra y el dominio", () => {
    expect(correoOculto("manuel@vennett.app")).toBe("m•••••@vennett.app");
  });
});

describe("aliasLimpio", () => {
  it("quita espacios y pasa a minúsculas", () => {
    expect(aliasLimpio("  Ana  ")).toBe("ana");
  });
});

describe("comentarioListo", () => {
  it("recorta el texto válido y rechaza vacío o solo espacios", () => {
    expect(comentarioListo("  El gráfico se corta  ")).toBe("El gráfico se corta");
    expect(comentarioListo("")).toBeNull();
    expect(comentarioListo("   \n\t ")).toBeNull();
  });
});
