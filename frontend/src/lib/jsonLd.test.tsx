import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JsonLd, migasJsonLd } from "./jsonLd";

describe("migasJsonLd", () => {
  it("construye BreadcrumbList en español con Vennett como primer nivel", () => {
    const migas = migasJsonLd("es", [
      { nombre: "Aprender", ruta: "/aprender" },
      { nombre: "Qué es Vennett", ruta: "/aprender/que-es-vennett" },
    ]);
    expect(migas).toEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Vennett", item: "https://vennett.app/" },
        { "@type": "ListItem", position: 2, name: "Aprender", item: "https://vennett.app/aprender" },
        { "@type": "ListItem", position: 3, name: "Qué es Vennett", item: "https://vennett.app/aprender/que-es-vennett" },
      ],
    });
  });

  it("antepone /en en las rutas cuando el idioma es inglés", () => {
    const migas = migasJsonLd("en", [
      { nombre: "Learn", ruta: "/aprender" },
    ]);
    expect(migas.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Vennett", item: "https://vennett.app/en" },
      { "@type": "ListItem", position: 2, name: "Learn", item: "https://vennett.app/en/aprender" },
    ]);
  });
});

describe("JsonLd", () => {
  it("escapa etiquetas peligrosas al renderizar el script JSON-LD", () => {
    const html = renderToStaticMarkup(<JsonLd datos={{ "@type": "Thing", name: "</script><x>" }} />);
    expect(html).toContain('type="application/ld+json"');
    expect(html).not.toContain("</script><x>");
    expect(html).toContain("\\u003c/script>");
  });
});
