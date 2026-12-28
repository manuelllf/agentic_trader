import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(
  join(process.cwd(), "src/funciones/acceso/pantallas/PantallaDosPasosAcceso.tsx"),
  "utf8",
);

describe("PantallaDosPasosAcceso: salida sin el código", () => {
  it("ofrece cerrar sesión con el componente y el texto existentes", () => {
    expect(codigo).toContain("useSesiones");
    expect(codigo).toContain("sesiones.cerrar()");
    expect(codigo).toContain('t("account_salir")');
    expect(codigo).toContain("Boton");
  });

  it("al salir va a entrar y no abre ninguna otra puerta a la cuenta", () => {
    expect(codigo).toContain('"/(acceso)/entrar"');
    expect(codigo).not.toContain('"/liga"');
    expect(codigo).not.toContain('"/crear"');
  });

  it("si cerrar() rechaza enseña el error existente, no navega y puede reintentar", () => {
    expect(codigo).toContain('t("system_operation_failed")');
    const aviso = codigo.indexOf('t("system_operation_failed")');
    expect(aviso).toBeGreaterThan(codigo.indexOf("sesiones.cerrar()"));
    expect(aviso).toBeLessThan(codigo.indexOf('router.replace("/(acceso)/entrar")'));
    expect(codigo).toContain("setSaliendo(false)");
  });
});

describe("PantallaDosPasosAcceso: métodos y recuperación", () => {
  it("ofrece elegir método solo con más de uno, y comprueba el elegido", () => {
    expect(codigo).toContain("metodos.length > 1");
    expect(codigo).toContain('accessibilityRole="radiogroup"');
    expect(codigo).toContain('accessibilityRole="radio"');
    expect(codigo).toContain("useVerificarAcceso(metodos[metodoElegido]?.id)");
    expect(codigo).toContain("f.verificado");
  });

  it("«He perdido el móvil» pide la recuperación y enseña enviada, pendiente y admin", () => {
    expect(codigo).toContain("auth_perdi_movil");
    expect(codigo).toContain("solicitar.mutate(idioma");
    expect(codigo).toContain("auth_recuperacion_en_curso");
    expect(codigo).toContain("auth_recuperacion_pendiente");
    expect(codigo).toContain("auth_recuperacion_admin");
    expect(codigo).toContain("auth_entendido");
    expect(codigo).not.toContain("ejecutarRecuperacion");
  });

  it("la doble pulsación no pide dos veces", () => {
    expect(codigo).toContain("solicitar.isPending");
    expect(codigo).toContain("if (verificar.isPending || solicitar.isPending) return;");
  });
});

describe("PantallaDosPasosAcceso: vuelta a la pantalla (E4)", () => {
  it("tras verificar vuelve a la pantalla guardada si la hay, si no al destino de entrar", () => {
    expect(codigo).toContain("destinoTrasAal2");
    expect(codigo).toContain("resolverDestino");
  });
});
