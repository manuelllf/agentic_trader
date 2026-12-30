import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/paginas/pantallas/Aprender.tsx"), "utf8");

describe("Aprender (móvil): el próximo corte sin medianoche engañosa", () => {
  it("la fecha y la hora del corte pasan por finDePlazo", () => {
    expect(codigo.match(/finDePlazo\(ciclo\.data\.corte\)/g)).toHaveLength(2);
  });
});
