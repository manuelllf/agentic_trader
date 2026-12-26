import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "app/+native-intent.tsx"), "utf8");

describe("redirectSystemPath", () => {
  it("reescribe el retorno sin guarda de plataforma, para iOS y Android", () => {
    expect(codigo).toContain("reescribirRetorno(path) ?? path");
    expect(codigo).not.toContain("Platform");
  });
});
