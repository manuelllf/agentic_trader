// Reglas de capas del plan: rutas → funciones → compartido → paquetes. Nada al revés, y las
// funciones no se importan entre sí ni por dentro: solo por su index.ts.
// Los adaptadores (infra) implementan los puertos de compartido y los recibe la raíz de la app.
const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");
const boundaries = require("eslint-plugin-boundaries");

module.exports = defineConfig([
  ...expo,
  {
    ignores: ["dist/**", "android/**", "ios/**", ".expo/**", "node_modules/**"],
  },
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { boundaries },
    settings: {
      "boundaries/elements": [
        { type: "rutas", pattern: "app/**" },
        { type: "funciones", pattern: "src/funciones/*", capture: ["funcion"] },
        { type: "compartido", pattern: "src/compartido/**" },
        { type: "infra", pattern: "src/infra/**" },
        { type: "widgets", pattern: "src/widgets/**" },
        { type: "segundo-plano", pattern: "src/segundo-plano/**" },
        { type: "modulos", pattern: "modules/**" },
      ],
    },
    rules: {
      "boundaries/no-unknown-files": "error",
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: [
            { from: { element: { type: "rutas" } }, allow: [{ to: { element: { type: ["funciones", "compartido", "infra", "widgets", "segundo-plano"] } } }] },
            { from: { element: { type: "segundo-plano" } }, allow: [{ to: { element: { type: ["compartido", "infra", "segundo-plano"] } } }] },
            { from: { element: { type: "funciones" } }, allow: [{ to: { element: { type: ["compartido", "widgets"] } } }] },
            { from: { element: { type: "compartido" } }, allow: [{ to: { element: { type: ["compartido", "widgets"] } } }] },
            { from: { element: { type: "infra" } }, allow: [{ to: { element: { type: ["infra", "compartido", "modulos"] } } }] },
            { from: { element: { type: "modulos" } }, allow: [{ to: { element: { type: ["modulos"] } } }] },
            { from: { element: { type: "widgets" } }, allow: [{ to: { element: { type: ["compartido", "widgets"] } } }] },
          ],
        },
      ],
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["@/funciones/*/*"], message: "Una función se importa por su index.ts, no por dentro." }],
      }],
    },
  },
  {
    // Configuración de herramientas en la raíz: no forman parte de la app.
    files: ["*.{js,ts}"],
    plugins: { boundaries },
    rules: { "boundaries/no-unknown-files": "off", "boundaries/dependencies": "off" },
  },
]);
