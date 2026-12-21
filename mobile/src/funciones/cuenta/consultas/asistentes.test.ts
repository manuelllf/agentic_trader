import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("asistentes de Cuenta", () => {
  it("los conectados se piden una sola vez y se comparten entre el bloque y la hoja", () => {
    const codigo = readFileSync(join(process.cwd(), "src/funciones/cuenta/consultas/asistentes.ts"), "utf8");
    // La hoja reutiliza la consulta de conectados ya pedida en vez de volver a pedir los grants.
    expect(codigo).toContain("fetchQuery");
    expect(codigo.match(/sesiones\.asistentesConectados\(\)/g)).toHaveLength(2);
  });

  it("ambas lecturas declaran ventana de frescura", () => {
    const codigo = readFileSync(join(process.cwd(), "src/funciones/cuenta/consultas/asistentes.ts"), "utf8");
    // Un minuto: conectar en otra pestaña se ve pronto sin pedir en cada vuelta.
    expect(codigo.match(/staleTime: 60_000/g)).toHaveLength(3);
    expect(codigo.match(/staleTime: 5 \* 60_000/g)).toHaveLength(1);
  });
});
