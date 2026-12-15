// @vitest-environment jsdom
vi.mock("@/lib/criptico/api", () => ({ confirmar: () => new Promise(() => {}), baja: () => new Promise(() => {}) }));
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import es from "@vennett/textos/messages/es/criptico.json";
import Token from "./Token";

describe("Token: confirmar y baja", () => {
  it("pinta solo el estado y el enlace de vuelta, sin cabecera ni pie propios", () => {
    const html = renderToString(<Token idioma="es" textos={es} token="abc123" accion="confirmar" />);
    expect(html).toContain('<main class="cr-estado" lang="es">');
    expect(html).toContain('href="/criptico"');
    expect(html).not.toMatch(/<header|<footer/);
  });

  it("en inglés vuelve al críptico inglés", () => {
    const html = renderToString(<Token idioma="en" textos={es} token="xyz" accion="baja" />);
    expect(html).toContain('href="/en/criptico"');
  });

  it("sin token dice que el enlace no es válido", () => {
    const html = renderToString(<Token idioma="es" textos={es} token="" accion="baja" />);
    expect(html).toContain(es.cr_token_invalido);
  });
});
