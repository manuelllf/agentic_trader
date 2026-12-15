import { afterEach, describe, expect, it } from "vitest";
import { asistentesMcpHabilitado } from "./habilitado";

const valorOriginal = process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED;

afterEach(() => {
  if (valorOriginal === undefined) delete process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED;
  else process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED = valorOriginal;
});

describe("asistentesMcpHabilitado", () => {
  it("esta desactivado si la variable no existe o no es true", () => {
    delete process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED;
    expect(asistentesMcpHabilitado()).toBe(false);
    process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED = "false";
    expect(asistentesMcpHabilitado()).toBe(false);
    process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED = "1";
    expect(asistentesMcpHabilitado()).toBe(false);
  });

  it("esta activado solo cuando NEXT_PUBLIC_MCP_PERSONAL_ENABLED es true", () => {
    process.env.NEXT_PUBLIC_MCP_PERSONAL_ENABLED = "true";
    expect(asistentesMcpHabilitado()).toBe(true);
  });
});
