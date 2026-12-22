// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { expect, it } from "vitest";
import es from "@vennett/textos/messages/es/common.json";
import en from "@vennett/textos/messages/en/common.json";
import FirmaAutor, { AutorBloque, enlacesFirma } from "./FirmaAutor";

// Igual que el blog: catálogo bajo el espacio "blog" y traducción con etiquetas.
function firma(idioma: "es" | "en") {
  const t = createTranslator({ locale: idioma, messages: { blog: idioma === "es" ? es : en }, namespace: "blog" }) as unknown as {
    rich: (clave: string, valores: Record<string, unknown>) => React.ReactNode;
  };
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <NextIntlClientProvider locale={idioma} messages={{}}>
      <FirmaAutor>{t.rich("firma_articulo", { autor: "Manuel", ...enlacesFirma(idioma) })}</FirmaAutor>
    </NextIntlClientProvider>,
  );
  return host;
}

const LINKEDIN = "https://www.linkedin.com/in/manuel-llao-freire-a10b69278";

it.each([
  ["es", "Lo escribe Manuel. Usamos IA", ["quiénes somos", "/quienes-somos"], ["política editorial", "/politica-editorial"]],
  ["en", "Written by Manuel. We use AI", ["about page", "/en/about-us"], ["editorial policy", "/en/editorial-policy"]],
] as const)("la firma en %s lleva el nombre a LinkedIn, y a Quiénes somos y a la política editorial", (idioma, inicio, uno, dos) => {
  const host = firma(idioma);
  expect(host.querySelector("p.firma-autor")?.textContent).toContain(inicio);
  expect([...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Manuel", LINKEDIN], [...uno], [...dos]]);
});

it("el bloque de autor es una línea sin insignia, con rol y perfiles con rel me", () => {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <NextIntlClientProvider locale="es" messages={{}}>
      <AutorBloque idioma="es" textos={{ rol: "Creador", linkedin: "LinkedIn", x: "X", quienes: "Quiénes somos", etiqueta: "Autoría" }} />
    </NextIntlClientProvider>,
  );
  const bloque = host.querySelector("aside.autor-bloque");
  expect(bloque?.getAttribute("aria-label")).toBe("Autoría");
  expect(host.textContent).not.toContain("ML");
  expect(host.querySelector(".firma-nombre strong")?.textContent).toBe("Manuel Llao");
  expect(host.querySelector(".firma-detalle")?.textContent).toBe("Creador");
  const enlaces = [...host.querySelectorAll(".firma-enlaces a")];
  expect(enlaces.map((a) => a.textContent)).toEqual(["LinkedIn", "X", "Quiénes somos"]);
  expect(enlaces[0].getAttribute("rel")).toContain("me");
  expect(enlaces[2].getAttribute("href")).toBe("/quienes-somos");
});
