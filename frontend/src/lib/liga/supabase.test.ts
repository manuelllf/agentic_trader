import { describe, expect, it } from "vitest";
import { rutaEnIdioma } from "@/i18n/rutas";
import { destinoSeguro } from "./supabase";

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
    expect(destinoSeguro("/x/../crear")).toBe("/crear");
    expect(destinoSeguro("/a//b")).toBe("/a//b");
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
