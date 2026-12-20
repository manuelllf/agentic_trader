import { describe, expect, it } from "vitest";
import { destinoTrasEntrar } from "./acceso";

describe("destino tras entrar", () => {
  it("lleva a Crear cuando la cuenta no tiene estrategias", async () => {
    expect(await destinoTrasEntrar(async () => ({ data: [] }))).toBe("/crear");
  });

  it("mantiene Liga cuando la cuenta ya tiene estrategias", async () => {
    expect(await destinoTrasEntrar(async () => ({ data: [{ id: "e1" }] }))).toBe("/liga");
  });

  it("cae a Liga si la lectura falla o no devuelve una lista", async () => {
    expect(await destinoTrasEntrar(async () => { throw new Error("sin red"); })).toBe("/liga");
    expect(await destinoTrasEntrar(async () => ({ data: "Sin conexión" }))).toBe("/liga");
  });
});
