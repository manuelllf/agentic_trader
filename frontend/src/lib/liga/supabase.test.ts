import { describe, expect, it } from "vitest";
import { rutaEnIdioma } from "@/i18n/rutas";
import { codificarDestino, destinoSeguro } from "./supabase";

const ORIGEN = "https://origen.invalido";

/** El resultado, resuelto otra vez sobre un origen falso, tiene que seguir en ese origen. */
function sigueEnOrigen(resultado: string): boolean {
  return new URL(resultado, ORIGEN).origin === ORIGEN;
}

const MALICIOSOS = [
  "/.//evil.example",
  "/x/..//evil.example",
  "/..//evil.example",
  "/%2e//evil.example",
  "/%2e%2e//evil.example",
  "/x/%2e%2e//evil.example",
  "//evil.example",
  "///evil.example",
  "////evil.example",
  "/\\evil.example",
  "/\\/evil.example",
  "\\evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "/\r/evil.example",
  "/%09/evil.example",
  "/%0a/evil.example",
  "/%0d/evil.example",
  "/%2f%2fevil.example",
  "/%2fevil.example",
  "/%5cevil.example",
  "/%5c%5cevil.example",
  "/%09%2fevil.example",
  "https://evil.example",
  "http://evil.example",
  "javascript:alert(1)",
  "",
  "evil.example",
  " /crear",
];

describe("destinoSeguro", () => {
  it("conserva destinos propios con consulta y fragmento", () => {
    expect(destinoSeguro("/crear?estilo=calidad")).toBe("/crear?estilo=calidad");
    expect(destinoSeguro("/crear?estilo=calidad#detalle")).toBe("/crear?estilo=calidad#detalle");
    expect(destinoSeguro("/liga")).toBe("/liga");
    expect(destinoSeguro("/")).toBe("/");
    expect(destinoSeguro("/en/liga")).toBe("/en/liga");
    expect(destinoSeguro("/mias?tab=1")).toBe("/mias?tab=1");
    expect(destinoSeguro("/x/../crear")).toBe("/liga");
    expect(destinoSeguro("/a//b")).toBe("/liga");
  });

  it("sin destino o sin barra inicial usa el destino por defecto", () => {
    expect(destinoSeguro(null)).toBe("/liga");
    expect(destinoSeguro(null, "/oauth/consent")).toBe("/oauth/consent");
    expect(destinoSeguro("crear")).toBe("/liga");
  });

  it.each(MALICIOSOS)("rechaza %j y cae al destino por defecto", (next) => {
    const resultado = destinoSeguro(next);
    expect(resultado).toBe("/liga");
    expect(sigueEnOrigen(resultado)).toBe(true);
  });

  it("lo que devuelve, resuelto otra vez, sigue en el mismo origen", () => {
    for (const next of [...MALICIOSOS, "/crear?estilo=calidad", "/liga", "/a//b"]) {
      expect(sigueEnOrigen(destinoSeguro(next))).toBe(true);
    }
  });

  // Misma tabla literal en backend/tests/test_liga_registro.py (TABLA_DESTINOS).
  const TABLA_DESTINOS: [string, boolean][] = [
    ["/crear?estilo=calidad", true], ["/crear", true], ["/liga", true], ["/", true],
    ["/en/liga", true], ["/mias?tab=1", true], ["/crear?estilo=calidad#detalle", true],
    ["/liga/", true],
    ["/crear?idea=empresas%20baratas", true], ["/crear?idea=empresas baratas", false],
    ["/crear?idea=P%2FE%20bajo", true], ["/crear?idea=n%C3%B3rdicas", true],
    ["/crear?idea=nórdicas", false], ["/crear?idea=S.P.500", true],
    ["/" + "a".repeat(511), true],
    ["", false], ["crear", false], ["evil.example", false],
    ["https://evil.example/phish", false],
    ["//evil.example/phish", false], ["///evil.example", false], ["////evil.example", false],
    ["/.//evil.example", false], ["/..//evil.example", false], ["/./..//evil.example", false],
    ["/x/../crear", false],
    ["/%2e%2e//evil.example", false], ["/%2E%2E//evil.example", false],
    ["/a/%2e%2e/%2e%2e//evil.example", false], ["/%2e//evil.example", false],
    ["/%2f%2fevil.example", false], ["/%2fevil.example", false],
    ["/%5cevil.example", false], ["/%5c%5cevil.example", false],
    ["/%09/evil.example", false], ["/%0a/evil.example", false], ["/%09%2fevil.example", false],
    ["/%252f%252fevil.example", false], ["/%252e%252e//evil.example", false],
    ["/%2520evil.example", false],
    ["/\\evil.example", false], ["/\\/evil.example", false], ["\\evil.example", false],
    ["/\t/evil.example", false], ["/\n/evil.example", false], ["/\r/evil.example", false],
    ["/crear?idea=a\tb", false], ["/crear?idea=a%09b", false],
    ["/crear con espacio", false], ["/crear%20con%20espacio", false],
    ["/%zz", false], ["/%FFevil.example", false],
    ["/" + "a".repeat(512), false], ["/" + "😀".repeat(511), false],
    ["/a//b", false], ["/crear\n", false],
    ["/crear" + String.fromCharCode(0x85) + "x", false],
    ["/" + String.fromCharCode(0x85) + "/evil.example", false],
    ["/crear?idea=a" + String.fromCharCode(0x85) + "b", false],
    ["/crear" + String.fromCharCode(0xFEFF) + "x", false],
    ["/crear?idea=a" + String.fromCharCode(0xFEFF) + "b", false],
    ["/" + String.fromCharCode(0xD800), false],
    ["/crear?idea=" + String.fromCharCode(0xD800), false],
    ["/crear?idea=a%7Fb", false], ["/oauth/consent?authorization_id=abc-123_X.y~z", true],
    ["/ficha/123", true], ["/estrategias/mi-estrategia-2", true], ["/admin", true],
    ["/cuenta/verificacion?next=/admin", true], ["/en/sign-up?next=/crear", true],
  ];

  it.each(TABLA_DESTINOS)("tabla compartida: %j valido=%s", (next, valido) => {
    expect(destinoSeguro(next)).toBe(valido ? next : "/liga");
  });

  it("codificarDestino deja pasar la idea con espacios y acentos, ya codificada", () => {
    const idea = "/crear?idea=empresas nórdicas baratas";
    expect(destinoSeguro(codificarDestino(idea))).toBe(
      "/crear?idea=empresas%20n%C3%B3rdicas%20baratas");
    expect(destinoSeguro(codificarDestino("/crear?idea=empresas%20baratas"))).toBe(
      "/crear?idea=empresas%20baratas");
    expect(codificarDestino(null)).toBeNull();
    expect(codificarDestino("/" + String.fromCharCode(0xD800))).toBeNull();
    expect(destinoSeguro(codificarDestino("/" + String.fromCharCode(0xD800)))).toBe("/liga");
  });

  it("el destino por defecto a medida se respeta ante un next malicioso", () => {
    expect(destinoSeguro("/.//evil.example", "/oauth/consent")).toBe("/oauth/consent");
  });

  it("compuesto con rutaEnIdioma no sale del origen en es ni en", () => {
    for (const idioma of ["es", "en"] as const) {
      for (const next of MALICIOSOS) {
        expect(sigueEnOrigen(rutaEnIdioma(destinoSeguro(next), idioma))).toBe(true);
      }
      expect(rutaEnIdioma(destinoSeguro("/.//evil.example"), idioma))
        .toBe(idioma === "en" ? "/en/liga" : "/liga");
    }
    expect(rutaEnIdioma(destinoSeguro("/entrar?next=%2Fcrear"), "en")).toBe("/en/sign-in?next=%2Fcrear");
    expect(rutaEnIdioma(destinoSeguro("/crear?estilo=calidad"), "en")).toBe("/crear?estilo=calidad");
    expect(rutaEnIdioma(destinoSeguro("/crear?estilo=calidad"), "es")).toBe("/crear?estilo=calidad");
  });
});
