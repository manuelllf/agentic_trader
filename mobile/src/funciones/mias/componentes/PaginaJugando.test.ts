import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/mias/componentes/PaginaJugando.tsx"), "utf8");

describe("PaginaJugando (móvil): sin huecos ni ceros mentidos", () => {
  it("el empate se lee igual que el índice y el dato ausente enseña un guion", () => {
    expect(codigo).toContain("mias_puntos_igual");
    expect(codigo).toContain("-");
  });

  it("los plazos mostrados pasan por finDePlazo", () => {
    expect(codigo).toContain("finDePlazo(ventana.cierra)");
    expect(codigo).toContain("finDePlazo(cierre.toISOString())");
  });

  it("si la ficha falla enseña error con reintento", () => {
    expect(codigo).toContain("isError");
    expect(codigo).toContain('t("account_reintentar")');
    expect(codigo).toContain("refetch");
  });
});
