// Genera css/liga-tokens.css a partir de tokens.json. El fichero generado se commitea:
// la web no necesita este script para compilar.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const dir = import.meta.dirname;
const datos = JSON.parse(readFileSync(resolve(dir, "tokens.json"), "utf8"));

const lineas = (mapa) => Object.entries(mapa).map(([k, v]) => `  ${k}: ${v};`);

const base = [
  ...lineas(datos.medidas),
  ...lineas(datos.claro),
].join("\n");

const oscuro = lineas(datos.oscuro).join("\n");

const css = `/* Generado por packages/tokens/construir.mjs desde tokens.json. No editar a mano. */
.lg {
${base}
}

@media (prefers-color-scheme: dark) {
  html:not([data-theme="light"]) .lg {
${oscuro.split("\n").map((l) => "  " + l).join("\n")}
  }
}

html[data-theme="dark"] .lg {
${oscuro}
}
`;

mkdirSync(resolve(dir, "css"), { recursive: true });
writeFileSync(resolve(dir, "css", "liga-tokens.css"), css);
console.log("css/liga-tokens.css generado");
