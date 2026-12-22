import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/cuenta/pantallas/PantallaDosPasos.tsx"), "utf8");

describe("copiar la clave de dos pasos", () => {
  it("copia al portapapeles con expo-clipboard y avisa, sin abrir la hoja de compartir", () => {
    expect(codigo).toContain("expo-clipboard");
    expect(codigo).toContain("setStringAsync");
    expect(codigo).toContain("account_clave_copiada");
    expect(codigo).not.toContain("Share.share");
  });
});
