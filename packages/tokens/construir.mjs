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
mkdirSync(resolve(dir, "src"), { recursive: true });
writeFileSync(resolve(dir, "css", "liga-tokens.css"), css);
console.log("css/liga-tokens.css generado");

// Salida para la app: colores resueltos (sin var()) y medidas en números. Lo que solo
// tiene sentido en el navegador (clamp, env, rem) se queda fuera.
const aCamel = (clave) => clave.replace(/^--/, "").replace(/-(\w)/g, (_, c) => c.toUpperCase());

const resolver = (mapa) => {
  const salida = {};
  for (const [clave, valor] of Object.entries(mapa)) {
    if (!clave.startsWith("--")) continue;
    const ref = /^var\((--[\w-]+)\)$/.exec(valor);
    salida[aCamel(clave)] = ref ? mapa[ref[1]] : valor;
  }
  return salida;
};

const medidas = {};
for (const [clave, valor] of Object.entries(datos.medidas)) {
  const px = /^(\d+(?:\.\d+)?)px$/.exec(valor);
  if (px) medidas[aCamel(clave)] = Number(px[1]);
  else if (/^\d+$/.test(valor)) medidas[aCamel(clave)] = Number(valor);
}

const ts = `// Generado por packages/tokens/construir.mjs desde tokens.json. No editar a mano.
export type ColoresTema = Record<keyof typeof claro, string>;

export const medidas = ${JSON.stringify(medidas, null, 2)} as const;

export const claro = ${JSON.stringify(resolver(datos.claro), null, 2)} as const;

export const oscuro: ColoresTema = ${JSON.stringify(resolver({ ...datos.claro, ...datos.oscuro }), null, 2)};

`;

writeFileSync(resolve(dir, "src", "tokens.ts"), ts);
console.log("src/tokens.ts generado");
