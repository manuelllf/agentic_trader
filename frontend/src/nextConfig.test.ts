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

  it("manda Vercel-CDN-Cache-Control y Cache-Control público solo en la lista blanca", async () => {
    const reglas = await configuracion.headers!();
    const cdn = reglas.filter((r) => r.headers.some((h) => h.key.toLowerCase() === "vercel-cdn-cache-control"));
    expect(cdn.length).toBeGreaterThan(0);
    const fuentes = cdn.map((r) => r.source);
    expect(fuentes).toContain("/");
    expect(fuentes).toContain("/en");
    expect(fuentes).toContain("/legal/privacidad");
    expect(fuentes).toContain("/en/legal/privacy");
    expect(fuentes).toContain("/criptico");
    expect(fuentes).not.toContain("/:path*");
    // Las carcasas de la app sí van a la CDN (sin datos); la API por el borde, nunca.
    expect(fuentes).toContain("/liga");
    expect(fuentes).toContain("/cuenta");
    expect(fuentes).toContain("/api/v/:path*");
    expect(fuentes).not.toContain("/admin");
    expect(fuentes).not.toContain("/blog/boletin/confirmar");
    expect(fuentes).not.toContain("/criptico/confirmar");
    const conCacheControl = reglas.filter((r) =>
      r.headers.some((h) => h.key.toLowerCase() === "cache-control" && h.value === "public, max-age=0, must-revalidate"));
    for (const regla of conCacheControl) {
      expect(regla.missing).toEqual([{ type: "header", key: "rsc" }]);
      expect(regla.headers).toContainEqual({ key: "Cache-Control", value: "public, max-age=0, must-revalidate" });
    }
  });
});
