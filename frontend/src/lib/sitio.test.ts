import { describe, expect, it } from "vitest";
import { metadataCompartir, metadataSinIndexar, tituloSeo } from "./sitio";

describe("indexación", () => {
  it("indexa lo público por defecto y deja fuera lo que se pida", () => {
    const base = { titulo: "Título", descripcion: "Descripción", idioma: "es", ruta: "/ficha/1" };
    expect(metadataCompartir(base).robots).toEqual({ index: true, follow: true });
    expect(metadataCompartir({ ...base, indexar: false }).robots).toEqual({ index: false, follow: false });
  });

  it("una página de sesión lleva su título y queda fuera de los buscadores", () => {
    expect(metadataSinIndexar("Cuenta · Vennett")).toEqual({
      title: "Cuenta · Vennett", robots: { index: false, follow: false },
    });
  });
});

describe("versiones por idioma", () => {
  const base = { titulo: "T", descripcion: "D" };
  it.each([
    ["es", "/liga", "https://vennett.app/liga"],
    ["en", "/liga", "https://vennett.app/en/liga"],
    ["es", "/", "https://vennett.app/"],
    ["en", "/", "https://vennett.app/en"],
  ])("en %s, %s es su propia canónica y anuncia las dos versiones", (idioma, ruta, canonica) => {
    const alternates = metadataCompartir({ ...base, idioma, ruta }).alternates;
    expect(alternates?.canonical).toBe(canonica);
    expect(alternates?.languages).toEqual({
      es: ruta === "/" ? "https://vennett.app/" : `https://vennett.app${ruta}`,
      en: ruta === "/" ? "https://vennett.app/en" : `https://vennett.app/en${ruta}`,
      "x-default": ruta === "/" ? "https://vennett.app/en" : `https://vennett.app/en${ruta}`,
    });
  });

  it("sin versión propia o sin indexar no hay canonical ni hreflang", () => {
    expect(metadataCompartir({ ...base, idioma: "en", ruta: "/ficha/1" }).alternates).toBeUndefined();
    expect(metadataCompartir({ ...base, idioma: "en", ruta: "/liga", indexar: false }).alternates).toBeUndefined();
  });

  it("anuncia la versión Markdown en alternates.types solo cuando se pide", () => {
    expect(metadataCompartir({ ...base, idioma: "es", ruta: "/calculadoras/fire" }).alternates?.types).toBeUndefined();
    expect(metadataCompartir({ ...base, idioma: "es", ruta: "/calculadoras/fire", markdown: true }).alternates?.types).toEqual({
      "text/markdown": "https://vennett.app/calculadoras/fire.md",
    });
    expect(metadataCompartir({ ...base, idioma: "en", ruta: "/calculadoras/fire", markdown: true }).alternates?.types).toEqual({
      "text/markdown": "https://vennett.app/en/calculators/fire.md",
    });
    expect(metadataCompartir({ ...base, idioma: "es", ruta: "/calculadoras/fire", indexar: false, markdown: true }).alternates).toBeUndefined();
  });
});

describe("metadataCompartir", () => {
  it.each([
    ["es", "es_ES", "Vennett: ¿tu idea le gana al S&P 500?"],
    ["en", "en_US", "Vennett: does your idea beat the S&P 500?"],
  ])("comparte en %s con imagen absoluta", (idioma, locale, alt) => {
    const metadata = metadataCompartir({ titulo: "Título", descripcion: "Descripción", idioma, ruta: "/legal/aviso" });
    expect(metadata).toMatchObject({
      title: "Título", description: "Descripción",
      openGraph: {
        title: "Título", description: "Descripción", siteName: "Vennett", type: "website",
        url: idioma === "en" ? "https://vennett.app/en/legal/notice" : "https://vennett.app/legal/aviso", locale,
        images: [{ url: `https://vennett.app/og-vennett-${idioma}.png`, width: 1200, height: 630, alt }],
      },
      twitter: {
        card: "summary_large_image", title: "Título", description: "Descripción",
        images: [{ url: `https://vennett.app/og-vennett-${idioma}.png`, width: 1200, height: 630, alt }],
      },
    });
  });
});

describe("tituloSeo", () => {
  it("deja intacto un título de hasta 60 caracteres", () => {
    expect(tituloSeo("Qué es Vennett")).toBe("Qué es Vennett");
  });

  it("corta en una palabra y no pasa de 60 caracteres", () => {
    const largo = "Nvidia presentó su 10-Q con cinco días de prórroga y reconoce debilidades de control";
    const corto = tituloSeo(largo);
    expect(corto.length).toBeLessThanOrEqual(60);
    expect(corto.endsWith("…")).toBe(true);
    expect(largo.startsWith(corto.slice(0, -1))).toBe(true);
    expect(corto).not.toMatch(/[\s,;:.\-]…$/);
  });
});
