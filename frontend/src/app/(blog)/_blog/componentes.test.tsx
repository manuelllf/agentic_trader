import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Leccion } from "./paginas";
import { Cuerpo } from "./componentes";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/blog/publico", async (orig) => ({
  ...(await orig<typeof import("@/lib/blog/publico")>()),
  leerPublicado: async () => ({
    slug: "prueba", titulo: "Título", resumen: "Conclusión primero.", cuerpo: "Cuerpo.",
    publicado_en: "2026-12-01T10:00:00Z", palabras: 200,
  }),
  listarPublicados: async () => [],
}));

const html = (cuerpo: string) => renderToStaticMarkup(<Cuerpo cuerpo={cuerpo} />);

it("muestra las imágenes de la carpeta del blog, también los SVG", () => {
  const salida = html("![Cómo decide Alpha](/blog/img/figura.svg)");
  expect(salida).toContain('<img src="/blog/img/figura.svg" alt="Cómo decide Alpha"');
  expect(salida).toContain('loading="lazy"');
});

it("con título pone un pie debajo de la imagen", () => {
  const salida = html('![alt](/blog/img/tarjeta.png "Tarjeta de venta")');
  expect(salida).toContain('<span class="blog-fig">');
  expect(salida).toContain('<span class="blog-fig-pie">Tarjeta de venta</span>');
});

it("un vídeo propio sale mudo, en bucle y con su texto accesible", () => {
  const salida = html("![Demo](/blog/img/demo.mp4)");
  expect(salida).toContain('<video src="/blog/img/demo.mp4"');
  expect(salida).toMatch(/muted/);
  expect(salida).toContain('aria-label="Demo"');
});

it("las imágenes de fuera, los data: y las rutas con «..» quedan en su texto alternativo", () => {
  for (const src of ["https://ejemplo.com/a.png", "data:image/svg+xml,<svg/>", "/blog/img/../../x.png", "/otra/a.png"]) {
    const salida = html(`![solo texto](${src})`);
    expect(salida, src).not.toContain("<img");
    expect(salida, src).not.toContain("<video");
    expect(salida, src).toContain("solo texto");
  }
});

it("las imágenes con referencia también se filtran", () => {
  const salida = html("![fuera][r]\n\n[r]: https://ejemplo.com/a.png");
  expect(salida).not.toContain("<img");
});

it("el artículo lleva la firma visible bajo la fecha con LinkedIn y X del autor, sin GitHub", async () => {
  const flujo = await renderToReadableStream(await Leccion({ idioma: "es", slug: "prueba" }));
  await flujo.allReady;
  const salida = await new Response(flujo).text();
  expect(salida).toContain('class="blog-autor"');
  expect(salida).toContain("Por Manuel Llao");
  for (const url of [
    "https://www.linkedin.com/in/manuel-llao-freire-a10b69278",
    "https://x.com/maanufr_",
  ]) expect(salida).toContain(`href="${url}"`);
  expect(salida).not.toContain("github.com");
  expect(salida.indexOf("blog-autor")).toBeLessThan(salida.indexOf("blog-entradilla"));
  expect(salida).toContain("firma-autor");
});
