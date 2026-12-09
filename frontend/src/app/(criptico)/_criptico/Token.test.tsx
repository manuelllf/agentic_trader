// @vitest-environment jsdom
vi.mock("@/components/AvisoIdioma", () => ({ AvisoIdioma: () => null }));
vi.mock("@/lib/criptico/api", () => ({ confirmar: () => new Promise(() => {}), baja: () => new Promise(() => {}) }));
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import es from "@vennett/textos/messages/es/criptico.json";
import Token from "./Token";

describe("Token: el cambio de idioma conserva el token", () => {
  it("en confirmar, el enlace en inglés lleva el token del correo", () => {
    const html = renderToString(<Token idioma="es" textos={es} token="abc123" accion="confirmar" />);
    expect(html).toContain('href="/en/criptico/confirmar?token=abc123"');
    expect(html).toContain('href="/criptico/confirmar?token=abc123"');
  });

  it("en baja, la misma acción en el otro idioma", () => {
    const html = renderToString(<Token idioma="en" textos={es} token="xyz" accion="baja" />);
    expect(html).toContain('href="/criptico/baja?token=xyz"');
  });

  it("sin token, los enlaces van a la acción sin consulta", () => {
    const html = renderToString(<Token idioma="es" textos={es} token="" accion="baja" />);
    expect(html).toContain('href="/en/criptico/baja"');
  });
});
