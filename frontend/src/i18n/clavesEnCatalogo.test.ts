import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "..");
const MSG = path.resolve(SRC, "..", "..", "packages", "textos", "messages");

function catalogo(locale: string): Set<string> {
  const claves = new Set<string>();
  for (const fichero of readdirSync(path.join(MSG, locale)).filter((f) => f.endsWith(".json"))) {
    for (const clave of Object.keys(JSON.parse(readFileSync(path.join(MSG, locale, fichero), "utf8")) as Record<string, string>)) {
      claves.add(clave);
    }
  }
  return claves;
}

function fuentes(dir: string, out: string[] = []): string[] {
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    if (entrada.name === "node_modules" || entrada.name === ".next") continue;
    const ruta = path.join(dir, entrada.name);
    if (entrada.isDirectory()) fuentes(ruta, out);
    else if (/\.(ts|tsx)$/.test(entrada.name) && !/\.test\.(ts|tsx)$/.test(entrada.name)) out.push(ruta);
  }
  return out;
}

// Toda clave literal de t()/t.rich() en web y móvil, y todo prefijo de plantilla, ha de existir en es y en.
describe("claves usadas en el código", () => {
  it("existen en el catálogo compartido en español e inglés", () => {
    const es = catalogo("es");
    const en = catalogo("en");
    const RAIZ = path.resolve(SRC, "..", "..");
    const fallos: string[] = [];
    for (const fichero of [...fuentes(SRC), ...fuentes(path.join(RAIZ, "mobile", "src"))]) {
      const rel = path.relative(RAIZ, fichero);
      readFileSync(fichero, "utf8").split("\n").forEach((linea, i) => {
        for (const m of linea.matchAll(/\bt(?:\.rich)?\(\s*(["'])([a-z][a-z0-9_]*)\1/g)) {
          if (!es.has(m[2]) || !en.has(m[2])) fallos.push(`${rel}:${i + 1} ${m[2]}`);
        }
        for (const m of linea.matchAll(/\bt(?:\.rich)?\(\s*`([a-z][a-z0-9_]*)/g)) {
          const prefijo = m[1];
          const enEs = [...es].some((c) => c.startsWith(prefijo));
          const enEn = [...en].some((c) => c.startsWith(prefijo));
          if (!enEs || !enEn) fallos.push(`${rel}:${i + 1} prefijo ${prefijo}`);
        }
      });
    }
    expect(fallos).toEqual([]);
  });
});
