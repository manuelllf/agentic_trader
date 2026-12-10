import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import builderEs from "@vennett/textos/messages/es/builder.json";
import { HojaAyudaPaso } from "./HojaAyudaPaso";

const catalogo = builderEs as Record<string, string>;
vi.mock("next-intl", () => ({
  useTranslations: () => (clave: string) => catalogo[clave] ?? clave,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>{children}</a>
  ),
}));

describe("HojaAyudaPaso", () => {
  it("pinta la ayuda contextual de cada uno de los 5 pasos y enlaza a Aprender", () => {
    const titulos = [
      "Cómo empezar una estrategia",
      "Cómo funcionan las reglas",
      "Cómo funcionan los criterios",
      "Cómo se forma tu cartera",
      "Antes de apuntarla",
    ];
    titulos.forEach((titulo, etapa) => {
      const html = renderToStaticMarkup(<HojaAyudaPaso etapa={etapa} abierta onCerrar={() => undefined} />);
      expect(html).toContain(titulo);
      expect(html).toContain('href="/aprender/crear-tu-estrategia"');
      expect(html).toContain("Ver guía completa en Aprender");
    });
  });
});
