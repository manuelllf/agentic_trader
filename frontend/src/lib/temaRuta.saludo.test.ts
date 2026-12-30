// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { aplicarTema, vestirDeApp } from "./temaRuta";

describe("vestirDeApp", () => {
  it("durante el saludo el tema es el de la app aunque la ruta de acceso pida claro", () => {
    aplicarTema("/entrar", true);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    const dejar = vestirDeApp();
    aplicarTema("/entrar", true);
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    dejar();
    aplicarTema("/entrar", true);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });
});
