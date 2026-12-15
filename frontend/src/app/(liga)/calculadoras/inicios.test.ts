import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function ficherosCliente(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) return ficherosCliente(ruta);
    return /\.tsx?$/.test(e.name) && readFileSync(ruta, "utf8").startsWith('"use client"') ? [ruta] : [];
  });
}

describe("componentes de cliente de las calculadoras", () => {
  it("no exportan constantes: el servidor las recibiría como referencia y pintaría NaN", () => {
    const conConstantes = ficherosCliente(__dirname).filter((f) => /^export const /m.test(readFileSync(f, "utf8")));
    expect(conConstantes).toEqual([]);
  });
});
