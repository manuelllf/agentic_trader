import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/acceso/pantallas/PantallaAcceso.tsx"), "utf8");

describe("PantallaAcceso: correo enviado", () => {
  it("el éxito solo se muestra al enviar de verdad, nunca al fallar la red", () => {
    expect(codigo).not.toContain("onSettled: hecho");
    expect(codigo).not.toContain("onSettled: () => { gastarCaptcha(); hecho(); }");
    expect(codigo).toContain("onSuccess:");
  });

  it("en recuperar el captcha se renueva también al fallar, para poder reintentar", () => {
    expect(codigo).toContain("onError: (fallo) => {");
    expect(codigo).toContain("gastarCaptcha();");
    expect(codigo).toContain("auth_captcha_fallo");
  });

  it("el enlace distingue el fallo reintentable de la respuesta genérica sin cuenta", () => {
    expect(codigo).toContain("falloReintentable(fallo)");
  });
});
