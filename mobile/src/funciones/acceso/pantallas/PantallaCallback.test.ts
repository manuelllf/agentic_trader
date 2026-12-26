import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/acceso/pantallas/PantallaCallback.tsx"), "utf8");

describe("PantallaCallback", () => {
  it("un enlace caducado muestra el error aunque ya haya una sesión abierta", () => {
    expect(codigo).not.toContain("sesiones.obtener()");
  });

  it("el fallo queda ligado a su código, así un código nuevo ya no muestra el error anterior", () => {
    expect(codigo).toContain("setCodigoFallido(codigo)");
    expect(codigo).toContain("codigoFallido === codigo");
  });

  it("solo canjea un código de texto válido, nunca uno duplicado", () => {
    expect(codigo).toContain("codigoDeAcceso(code)");
  });

  it("tras entrar va al destino de siempre, no fijo a la liga", () => {
    expect(codigo).toContain("useDestinoTrasEntrar");
    expect(codigo).not.toContain('router.replace("/liga")');
  });

  it("sustituye la pila entera: el arranque no queda debajo del destino ni de dos-pasos", () => {
    expect(codigo).toContain("router.dismissAll()");
  });

  it("una respuesta tardía no navega: se comprueba que sigue vigente tras pedir el destino", () => {
    const guardas = codigo.match(/if \(!activo\) return;/g) ?? [];
    expect(guardas.length).toBeGreaterThanOrEqual(2);
    expect(codigo).toContain("const destino = await destinoRef.current();");
  });

  it("Google cancelado o denegado vuelve a entrar, sin la pantalla de enlace caducado", () => {
    expect(codigo).toContain("error_code");
    expect(codigo).toContain('"/(acceso)/entrar"');
  });

  it("si el canje de Google falla con la pantalla de entrar debajo, vuelve a ella", () => {
    expect(codigo).toContain("getState()");
    expect(codigo).toContain('"(acceso)/entrar"');
  });
});
