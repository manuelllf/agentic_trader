// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { acabaDeAvisar, avisarError } from "./errores";

describe("acabaDeAvisar", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("reconoce el mensaje que acaba de salir en el aviso compartido y lo olvida pronto", () => {
    vi.useFakeTimers();
    avisarError("El servidor no responde.");
    expect(acabaDeAvisar("El servidor no responde.")).toBe(true);
    expect(acabaDeAvisar("La ventana está cerrada.")).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(acabaDeAvisar("El servidor no responde.")).toBe(false);
  });
});
