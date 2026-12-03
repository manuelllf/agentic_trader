// Flat config de ESLint con las reglas oficiales de Next (core-web-vitals + typescript).
// Sin reglas propias: el gate es el estándar de Next, ni más ni menos.
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTypescript,
  // next-env.d.ts lo genera Next en cada build (no se edita): fuera del lint.
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts"] },
];

export default eslintConfig;
