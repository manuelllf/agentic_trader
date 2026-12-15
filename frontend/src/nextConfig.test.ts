import { describe, expect, it } from "vitest";
import configuracion from "../next.config";

describe("cabeceras de next.config", () => {
  it("no fija ninguna Content-Security-Policy: en Vercel taparía el nonce que pone el proxy", async () => {
    const reglas = await configuracion.headers!();
    const claves = reglas.flatMap((r) => r.headers.map((h) => h.key.toLowerCase()));
    expect(claves).not.toContain("content-security-policy");
    expect(claves).not.toContain("content-security-policy-report-only");
    expect(claves).toContain("x-frame-options");
  });

  it("manda HSTS con preload y COOP que no rompe los popups propios", async () => {
    const reglas = await configuracion.headers!();
    const cabeceras = Object.fromEntries(reglas.flatMap((r) => r.headers.map((h) => [h.key.toLowerCase(), h.value])));
    expect(cabeceras["strict-transport-security"]).toContain("preload");
    expect(cabeceras["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
  });
});
