import { describe, expect, it } from "vitest";
import {
  CLAUDE_CLIENT_ID,
  ORDEN_PROVEEDORES,
  PROVEEDORES,
  URL_MCP,
  proveedorPorNombre,
} from "./proveedores";

describe("proveedores MCP", () => {
  it("expone la direccion MCP oficial y el orden de proveedores", () => {
    expect(URL_MCP).toBe("https://vennett.app/api/mcp/me");
    expect(ORDEN_PROVEEDORES).toEqual(["claude", "openai", "mistralai", "perplexity"]);
  });

  it("solo incluye identificador de cliente publico para Claude", () => {
    expect(CLAUDE_CLIENT_ID).toBe("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");
    expect(PROVEEDORES.claude.clientId).toBe("dcb0bc49-b1b6-4b63-ab83-04b8163d3045");
    expect(PROVEEDORES.openai.clientId).toBeUndefined();
    expect(PROVEEDORES.mistralai.clientId).toBeUndefined();
    expect(PROVEEDORES.perplexity.clientId).toBeUndefined();
  });

  it("identifica el proveedor por el nombre del cliente OAuth y devuelve null si es desconocido", () => {
    expect(proveedorPorNombre("Claude")).toBe("claude");
    expect(proveedorPorNombre("Claude Web")).toBe("claude");
    expect(proveedorPorNombre("Anthropic MCP")).toBe("claude");
    expect(proveedorPorNombre("ChatGPT")).toBe("openai");
    expect(proveedorPorNombre("OpenAI Connector")).toBe("openai");
    expect(proveedorPorNombre("Mistral Vibe")).toBe("mistralai");
    expect(proveedorPorNombre("Perplexity")).toBe("perplexity");
    expect(proveedorPorNombre("Mi asistente local")).toBeNull();
    expect(proveedorPorNombre("   ")).toBeNull();
    expect(proveedorPorNombre(undefined)).toBeNull();
  });
});
