import { describe, expect, it } from "vitest";
import {
  aliasLimpio,
  claveValida,
  comentarioListo,
  correoOculto,
  limpiaBloqueo,
  requisitosClave,
  resumenAvisosCuenta,
} from "./cuenta";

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

describe("resumenAvisosCuenta", () => {
  it("espeja los cuatro estados de la web segun push del dispositivo y correo", () => {
    expect(resumenAvisosCuenta(false, true, true)).toBe("app_cuenta_avisos_resumen");
    expect(resumenAvisosCuenta(false, true, false)).toBe("app_cuenta_avisos_solo_push");
    expect(resumenAvisosCuenta(false, false, true)).toBe("account_avisos_resumen_correo");
    expect(resumenAvisosCuenta(false, false, false)).toBe("account_avisos_resumen_ninguno");
  });

  it("mientras el push se resuelve no hay resumen, como en la web", () => {
    expect(resumenAvisosCuenta(true, true, true)).toBeNull();
  });
});

describe("correoOculto", () => {
  it("deja la primera letra y el dominio", () => {
    expect(correoOculto("manuel@vennett.app")).toBe("m•••••@vennett.app");
  });
});

describe("limpiaBloqueo", () => {
  it("limpia el bloqueo solo con el permiso concedido", () => {
    expect(limpiaBloqueo("concedido", true)).toBe(false);
    expect(limpiaBloqueo("denegado", true)).toBe(true);
    expect(limpiaBloqueo("denegado", false)).toBe(false);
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
