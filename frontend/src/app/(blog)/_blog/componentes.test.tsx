import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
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

it("en un artículo en inglés los enlaces internos van a la versión en inglés", () => {
  const salida = renderToStaticMarkup(
    <Cuerpo cuerpo={"Ve a [crear cuenta](/registrar) o a [la liga](/liga)."} idioma="en" />,
  );
  expect(salida).toContain('<a href="/en/sign-up">crear cuenta</a>');
  expect(salida).toContain('<a href="/en/liga">la liga</a>');
});

it("los enlaces internos usan Link y los externos mantienen noopener noreferrer", () => {
  const salida = html("Ve a [crear cuenta](/registrar) o a [fuera](https://ejemplo.com/a).");
  expect(salida).toContain('<a href="/registrar">crear cuenta</a>');
  expect(salida).toContain('href="https://ejemplo.com/a" rel="noopener noreferrer"');
});

it("los enlaces absolutos propios usan Link como los relativos y los externos no cambian", () => {
  const salida = html("Ve a [crear cuenta](https://vennett.app/registrar?via=blog#alta), "
    + "a [www](https://www.vennett.app/registrar) o a [fuera](https://ejemplo.com/a).");
  expect(salida).toContain('<a href="/registrar?via=blog#alta">crear cuenta</a>');
  expect(salida).toContain('<a href="/registrar">www</a>');
  expect(salida).toContain('href="https://ejemplo.com/a" rel="noopener noreferrer"');
  expect(salida).not.toContain('href="https://vennett.app/registrar?via=blog#alta"');
});

it("dobles barras o invertidas tras el dominio, o al empezar, no son enlaces internos", () => {
  const salida = html("Mira [uno](https://vennett.app//evil.com), [dos](https://vennett.app/\\evil.com) "
    + "y [tres](/\\evil.com); el externo [cuatro](//ejemplo.com/a) no cambia.");
  expect(salida).toContain('href="https://vennett.app//evil.com" rel="noopener noreferrer"');
  expect(salida).toContain('href="https://vennett.app/%5Cevil.com" rel="noopener noreferrer"');
  expect(salida).toContain('<a href="/%5Cevil.com">tres</a>');
  expect(salida).toContain('href="//ejemplo.com/a" rel="noopener noreferrer"');
  expect(salida).not.toContain('href="//evil.com"');
});

it("un dominio que solo empieza como vennett.app sigue siendo externo", () => {
  const salida = html("Mira [eso](https://vennett.app.ejemplo.com/registrar).");
  expect(salida).toContain('href="https://vennett.app.ejemplo.com/registrar" rel="noopener noreferrer"');
});

it("el artículo lleva la línea de autoría con la fecha, LinkedIn y X, sin insignia ni GitHub", async () => {
  const flujo = await renderToReadableStream(
    <NextIntlClientProvider locale="es" messages={{}}>{await Leccion({ idioma: "es", slug: "prueba" })}</NextIntlClientProvider>,
  );
  await flujo.allReady;
  const salida = await new Response(flujo).text();
  expect(salida).toContain('class="blog-autor"');
  expect(salida).not.toContain("blog-autor-medallon");
  expect(salida).not.toContain(">ML<");
  const linea = salida.slice(salida.indexOf("blog-autor"), salida.indexOf("blog-entradilla"));
  expect(linea).toContain(">Por </span><strong>Manuel Llao</strong>");
  expect(linea).toContain("1 de diciembre de 2026");
  expect(linea).toContain("1 min de lectura");
  expect(linea).toContain('aria-label="Perfiles de Manuel Llao"');
  for (const url of [
    "https://www.linkedin.com/in/manuel-llao-freire-a10b69278",
    "https://x.com/maanufr_",
  ]) expect(linea).toContain(`href="${url}"`);
  expect(linea).toContain('rel="me noopener noreferrer"');
  expect(linea).toContain(">@maanufr_</a>");
  expect(salida).not.toContain("github.com");
  expect(salida).toContain("firma-autor");
});
