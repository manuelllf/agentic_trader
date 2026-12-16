import { describe, expect, it } from "vitest";
import { correoInicial } from "./correoAlta";

describe("correoInicial", () => {
  const ahora = Date.parse("2026-12-16T12:00:00Z");
  it("arranca activado en una cuenta de hoy aunque el correo esté apagado de fábrica", () => {
    expect(correoInicial(false, "2026-12-16T09:00:00Z", ahora)).toBe(true);
  });
  it("respeta a una cuenta antigua con el correo apagado", () => {
    expect(correoInicial(false, "2026-11-01T09:00:00Z", ahora)).toBe(false);
  });
  it("mantiene el correo encendido", () => {
    expect(correoInicial(true, "2026-11-01T09:00:00Z", ahora)).toBe(true);
  });
  it("sin fecha de alta no lo activa", () => {
    expect(correoInicial(false, undefined, ahora)).toBe(false);
  });
});
