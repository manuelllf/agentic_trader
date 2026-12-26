import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const seguimiento = readFileSync(join(process.cwd(), "src/app/(liga)/mias/Seguimiento.tsx"), "utf8");
const hojas = readFileSync(join(process.cwd(), "src/app/(liga)/mias/HojasSeguimiento.tsx"), "utf8");

describe("Seguimiento sin huecos invisibles", () => {
  it("sin cifra se enseña un guion, no un hueco vacío", () => {
    expect(seguimiento).not.toContain('<span className="mi-cf-vacio" />');
    expect(seguimiento).toContain("-");
  });

  it("el campo de importe usa el placeholder traducido, no el fijo en español", () => {
    expect(hojas).not.toContain('placeholder="0,00"');
    expect(hojas).toContain('t("seguimiento_ph_precio")');
  });
});
