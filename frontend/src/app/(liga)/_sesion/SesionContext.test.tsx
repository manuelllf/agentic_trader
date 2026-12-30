// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { destinoSiFaltaAal2, esRutaPublicaSinYo } from "./SesionContext";

describe("destinoSiFaltaAal2 (E4)", () => {
  it("conserva el destino actual en next al mandar a entrar", () => {
    expect(destinoSiFaltaAal2("/cuenta", "")).toBe("/entrar?next=%2Fcuenta");
    expect(destinoSiFaltaAal2("/liga/abc", "?pestana=2")).toBe(
      "/entrar?next=%2Fliga%2Fabc%3Fpestana%3D2");
    expect(destinoSiFaltaAal2("/en/cuenta", "")).toBe("/entrar?next=%2Fen%2Fcuenta");
  });

  it("no redirige desde entrar ni desde la recuperación, para no entrar en bucle", () => {
    expect(destinoSiFaltaAal2("/entrar", "")).toBeNull();
    expect(destinoSiFaltaAal2("/en/entrar", "")).toBeNull();
    expect(destinoSiFaltaAal2("/cuenta/verificacion/recuperar", "?token=x")).toBeNull();
    // En inglés la entrada es /sign-in (rutas.ts): exenta igual que /entrar, o bucle.
    expect(destinoSiFaltaAal2("/en/sign-in", "")).toBeNull();
    expect(destinoSiFaltaAal2("/sign-in", "")).toBeNull();
  });
});

describe("esRutaPublicaSinYo", () => {
  it("las páginas públicas no piden el perfil aunque haya sesión", () => {
    for (const ruta of ["/", "/como-funciona", "/estrategias", "/calculadoras/cagr",
      "/aprender", "/pantallas", "/legal/cookies", "/contacto", "/quienes-somos",
      "/politica-editorial", "/mcp", "/en/legal", "/en"]) {
      expect(esRutaPublicaSinYo(ruta), ruta).toBe(true);
    }
  });

  it("las pantallas de la app sí lo piden", () => {
    for (const ruta of ["/liga", "/mias", "/cuenta", "/cuenta/avisos", "/privadas",
      "/ficha/e1", "/crear", "/avisos-alta", "/completar"]) {
      expect(esRutaPublicaSinYo(ruta), ruta).toBe(false);
    }
  });
});
