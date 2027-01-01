import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/app/(liga)/_ui/luz.css"), "utf8");

// Sin clase dentro de :has(), la regla general (main.mi, main.cr...) gana y el fondo vuelve a petróleo.
it("el color de la estrategia pesa igual que la luz general, en Mías y en el editor", () => {
  const reglas = css.match(/:has\(main[^{}]*?\[data-luz-escudo="1"\]\)/g) ?? [];
  expect(reglas.length).toBeGreaterThan(0);
  expect(reglas.filter((r) => r !== ':has(main:is(.mi, .cr)[data-luz-escudo="1"])')).toEqual([]);
});
