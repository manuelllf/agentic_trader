import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { avisarFaltaAal2, esFaltaAal2, registrarAlFaltaAal2 } from "./Api";

// La respuesta exacta que produce app.main (generada por el backend), en es y en: el
// detalle va traducido y sin prefijo; lo que identifica la puerta es el campo `code`.
const fixture = JSON.parse(
  readFileSync(join(process.cwd(), "../packages/liga-contrato/falta-aal2-respuesta.json"), "utf8"),
) as Record<"es" | "en", { body: unknown }>;

describe("falta_aal2 (E4)", () => {
  it("reconoce el código estable de la respuesta real y avisa una sola vez por ventana", () => {
    expect(esFaltaAal2(fixture.es.body)).toBe(true);
    expect(esFaltaAal2(fixture.en.body)).toBe(true);
    // El prefijo antiguo en el texto, sin `code`, ya no vale: nunca se decide por el texto.
    expect(esFaltaAal2({ detail: "falta_aal2: Falta el código." })).toBe(false);
    expect(esFaltaAal2({ detail: "Otro permiso." })).toBe(false);
    expect(esFaltaAal2(null)).toBe(false);
    const handler = vi.fn();
    const soltar = registrarAlFaltaAal2(handler);
    const ahora = Date.now();
    const reloj = vi.spyOn(Date, "now").mockReturnValue(ahora + 600_000);
    avisarFaltaAal2(fixture.es.body);
    avisarFaltaAal2(fixture.es.body);
    expect(handler).toHaveBeenCalledTimes(1);
    reloj.mockRestore();
    soltar();
    avisarFaltaAal2(fixture.es.body);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
