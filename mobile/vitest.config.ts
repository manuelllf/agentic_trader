import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

// Solo lógica pura: lo que toca React Native o el sistema se prueba en el dispositivo.
export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  test: { include: ["src/**/*.test.ts"] },
});
