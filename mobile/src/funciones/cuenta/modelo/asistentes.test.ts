import { describe, expect, it } from "vitest";
import {
  fechaConectado,
  mapaConfirmados,
  mapaPermisos,
  nombreAsistente,
  proveedorPorId,
  proveedorPorNombre,
  proveedoresLibres,
  unirNombres,
  urlMcp,
  urlPaginaMcp,
  urlRecurso,
} from "./asistentes";

describe("proveedorPorNombre", () => {
  it("reconoce los cuatro proveedores por su nombre comercial", () => {
    expect(proveedorPorNombre("Claude")).toBe("claude");
    expect(proveedorPorNombre("Anthropic Claude")).toBe("claude");
    expect(proveedorPorNombre("ChatGPT")).toBe("openai");
    expect(proveedorPorNombre("OpenAI")).toBe("openai");
    expect(proveedorPorNombre("Mistral Vibe")).toBe("mistralai");
    expect(proveedorPorNombre("Perplexity")).toBe("perplexity");
  });

  it("devuelve null ante desconocidos, espacios y vacío", () => {
    expect(proveedorPorNombre("Otro asistente")).toBeNull();
    expect(proveedorPorNombre("  ")).toBeNull();
    expect(proveedorPorNombre(null)).toBeNull();
    expect(proveedorPorNombre(undefined)).toBeNull();
  });
});

describe("proveedorPorId", () => {
  it("acepta solo los cuatro ids de ruta", () => {
    expect(proveedorPorId("claude")).toBe("claude");
    expect(proveedorPorId("gemini")).toBeNull();
    expect(proveedorPorId(undefined)).toBeNull();
  });
});

describe("proveedoresLibres", () => {
  it("quita los ya conectados y conserva el orden", () => {
    expect(proveedoresLibres(["mistralai", null, "claude"])).toEqual(["openai", "perplexity"]);
    expect(proveedoresLibres([])).toEqual(["claude", "openai", "mistralai", "perplexity"]);
    expect(proveedoresLibres(["claude", "openai", "mistralai", "perplexity"])).toEqual([]);
  });
});

describe("direcciones sobre la web configurada", () => {
  it("compone el MCP y el recurso sin duplicar la barra final", () => {
    expect(urlMcp("https://vennett.app/")).toBe("https://vennett.app/api/mcp/me");
    expect(urlRecurso("https://vennett.app")).toBe("https://vennett.app/api/mcp/recurso");
    expect(urlMcp("http://localhost:3000")).toBe("http://localhost:3000/api/mcp/me");
  });

  it("compone la página pública del MCP en el idioma de la app", () => {
    expect(urlPaginaMcp("https://vennett.app/", "es")).toBe("https://vennett.app/mcp");
    expect(urlPaginaMcp("https://vennett.app", "en")).toBe("https://vennett.app/en/mcp");
  });
});

describe("mapaConfirmados", () => {
  it("indexa si cada permiso fue confirmado en aal2", () => {
    expect(mapaConfirmados([
      { client_id: "a", confirmado_aal2_en: "2026-12-26T10:00:00Z" },
      { client_id: "b", confirmado_aal2_en: null },
    ])).toEqual({ a: true, b: false });
    expect(mapaConfirmados([])).toEqual({});
  });
});

describe("mapaPermisos", () => {
  it("indexa los borradores por cliente", () => {
    expect(mapaPermisos([{ client_id: "a", borradores: true }, { client_id: "b", borradores: false }])).toEqual({ a: true, b: false });
    expect(mapaPermisos([])).toEqual({});
  });
});

describe("nombreAsistente y fechaConectado", () => {
  it("usa el nombre del cliente o el de reserva", () => {
    const base = { clientId: "x", conectadoEn: "2026-12-12T10:00:00Z" };
    expect(nombreAsistente({ ...base, nombre: "Claude" }, "Sin nombre")).toBe("Claude");
    expect(nombreAsistente({ ...base, nombre: null }, "Sin nombre")).toBe("Sin nombre");
    expect(nombreAsistente({ ...base, nombre: "  " }, "Sin nombre")).toBe("Sin nombre");
  });

  it("formatea la fecha en español y en inglés, o null si no vale", () => {
    expect(fechaConectado("2026-06-15T12:00:00Z", "es")).toContain("junio");
    expect(fechaConectado("2026-06-15T12:00:00Z", "en")).toContain("June");
    expect(fechaConectado("no-es-fecha", "es")).toBeNull();
    expect(fechaConectado(undefined, "es")).toBeNull();
  });
});

describe("unirNombres", () => {
  it("une dos nombres con la conjunción del idioma", () => {
    expect(unirNombres(["Claude", "Mistral Vibe"], "es")).toBe("Claude y Mistral Vibe");
    expect(unirNombres(["Claude", "Mistral Vibe"], "en")).toBe("Claude and Mistral Vibe");
    expect(unirNombres(["Claude"], "es")).toBe("Claude");
    expect(unirNombres([], "es")).toBe("");
  });
});
