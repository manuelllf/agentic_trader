import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/app/(liga)/mias/page.tsx"), "utf8");

describe("Mías por URL", () => {
  it("la estrategia llega en ?estrategia= y se resuelve primero por id y luego por nombre", () => {
    expect(codigo).toContain('searchParams.get("estrategia")');
    expect(codigo).toContain("e.id === estrategiaParam");
    expect(codigo).toContain("e.nombre === estrategiaParam");
  });

  it("al cambiar de página se escribe la URL para que página y dirección coincidan", () => {
    expect(codigo).toContain('q.set("estrategia"');
  });

  it("toda forma de elegir estrategia pasa por la misma función que escribe la URL", () => {
    expect(codigo).not.toContain("onClick={() => setPagina(idx)}");
    expect(codigo).toContain("onClick={() => irAPagina(idx)}");
  });

  it("si el filtro esconde la estrategia destino, el destino manda y el filtro se limpia", () => {
    expect(codigo).toContain('setFiltro("todas")');
  });
});
