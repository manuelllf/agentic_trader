import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Guardia: fuera de la propia Enlace, la administración, las carpetas del blog y el críptico
// (montan la URL por idioma, con rutaBlog o ruta(idioma)) y EstadoEnlace (solo lee useLinkStatus,
// no enlaza), nadie importa el Link de Next: uno directo manda al visitante en inglés a la española.
const RAIZ = join(import.meta.dirname, "..");
const PERMITIDOS = [
  "components/Enlace.tsx",
  "app/(blog)/",
  "app/(criptico)/",
  "app/(admin)/",
  "app/(liga)/_ui/EstadoEnlace.tsx",
];

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((pieza) => {
    const ruta = join(dir, pieza.name);
    if (pieza.isDirectory()) return archivos(ruta);
    return /\.(ts|tsx)$/.test(pieza.name) && !/\.(test|spec)\.(ts|tsx)$/.test(pieza.name) ? [ruta] : [];
  });
}

describe("guardia de enlaces", () => {
  it("solo Enlace importa next/link fuera de administración, blog y críptico", () => {
    const infractores = archivos(RAIZ)
      .filter((ruta) => /from\s+["']next\/link["']/.test(readFileSync(ruta, "utf8")))
      .map((ruta) => relative(RAIZ, ruta))
      .filter((ruta) => !PERMITIDOS.some((permitido) => ruta.startsWith(permitido)));
    expect(infractores).toEqual([]);
  });
});
