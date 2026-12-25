import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITES_MINUTO, reiniciarLimites } from "@/lib/mcp/guardas";
import { HERRAMIENTAS_PUBLICAS } from "@/lib/mcp/herramientas/publicas";

vi.mock("@/lib/mcp/sesion", async (original) => ({
  ...(await original<typeof import("@/lib/mcp/sesion")>()),
  verificarTokenOAuth: vi.fn(async (token?: string) =>
    token === "token-bueno" ? { token, clientId: "cliente", scopes: ["openid"], extra: { sub: "usuario-1" } } : undefined,
  ),
}));

import { GET, POST } from "./route";

const VERSION = "2026-07-28";
const META = {
  "io.modelcontextprotocol/protocolVersion": VERSION,
  "io.modelcontextprotocol/clientInfo": { name: "prueba", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

const pedir = (method: string, params: Record<string, unknown> = {}, token?: string) =>
  POST(
    new Request("https://vennett.app/api/mcp/me", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": VERSION,
        "mcp-method": method,
        ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
    }),
  );

type Cuerpo = { result?: { structuredContent: Record<string, unknown>; isError?: boolean; tools?: { name: string }[] }; error?: unknown };
const llamar = async (name: string, args: Record<string, unknown> = {}, token = "token-bueno") =>
  (await (await pedir("tools/call", { name, arguments: args }, token)).json()) as Cuerpo;

const ID = "11111111-1111-4111-8111-111111111111";

describe("MCP personal", () => {
  beforeEach(() => {
    reiniciarLimites();
    vi.stubEnv("MCP_PERSONAL_ENABLED", "true");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("está apagado salvo que se encienda", async () => {
    vi.stubEnv("MCP_PERSONAL_ENABLED", "");
    expect((await pedir("tools/list", {}, "token-bueno")).status).toBe(404);
  });

  it("sin token responde 401 con la pista de descubrimiento", async () => {
    const r = await pedir("tools/list");
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain("resource_metadata=");
    expect(r.headers.get("www-authenticate")).toContain("/.well-known/oauth-protected-resource/api/mcp/me");
  });

  it("un token que no es de cliente OAuth no pasa", async () => {
    expect((await pedir("tools/list", {}, "sesion-del-navegador")).status).toBe(401);
    expect((await GET(new Request("https://vennett.app/api/mcp/me"))).status).toBe(401);
  });

  it("incluye todo lo del MCP público, para que con cuenta baste un conector", async () => {
    const cuerpo = (await (await pedir("tools/list", {}, "token-bueno")).json()) as { result: { tools: { name: string }[] } };
    const nombres = cuerpo.result.tools.map((t) => t.name);
    expect(nombres).toEqual(expect.arrayContaining(HERRAMIENTAS_PUBLICAS.map((h) => h.nombre)));
    expect(new Set(nombres).size).toBe(nombres.length);
  });

  it("lista las herramientas personales: todo lectura salvo la de borradores", async () => {
    const cuerpo = (await (await pedir("tools/list", {}, "token-bueno")).json()) as { result: { tools: { name: string; title: string; annotations: { title?: string } }[] } };
    expect(cuerpo.result.tools.filter((t) => !t.title || t.annotations.title !== t.title).map((t) => t.name)).toEqual([]);
    expect(cuerpo.result.tools.map((t) => t.name)).toEqual([
      "get_my_strategies", "get_my_strategy_detail", "get_my_jornada_results", "get_my_round_attribution", "get_my_league_position",
      "get_strategy_catalog", "check_strategy_draft", "create_strategy_draft",
      "get_league_standings", "get_house_strategies", "run_financial_calculator",
      "search_blog_articles", "get_blog_article", "get_glossary_guide",
      "list_stock_screens", "get_stock_screen", "get_house_round_history",
    ]);
    for (const t of cuerpo.result.tools) {
      const escribe = t.name === "create_strategy_draft";
      expect(t.annotations).toMatchObject({ readOnlyHint: !escribe, destructiveHint: false, openWorldHint: false });
    }
  });

  it("pide al backend con el token del propio titular y da forma a la respuesta", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([{
        id: ID, nombre: "Mi estrategia", estado: "jugando", visibilidad: "privada", renueva_cada_dia_1: true,
        ultima_jornada: { numero: 3, dia_base: "2026-12-01", dia_fin: "2026-12-05", rentabilidad: "2.5000", sp500: "1.0000", diferencia: "1.5000" },
      }])),
    );
    const { result } = await llamar("get_my_strategies");
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toContain("/liga/mcp/estrategias?incluir_borradores=true");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-bueno");
    const e = (result?.structuredContent.strategies as { last_round: { return_pct: number; difference_vs_sp500_pp: number } }[])[0];
    expect(e.last_round.return_pct).toBe(2.5);
    expect(e.last_round.difference_vs_sp500_pp).toBe(1.5);
    expect(result?.structuredContent.disclaimer).toBeTruthy();
  });

  it("explica una jornada cerrada propia: empresas y sectores con su aporte", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        estrategia_id: ID, estrategia_nombre: "Mi estrategia",
        jornada: { numero: 4, dia_base: "2026-11-02", dia_fin: "2026-11-30", rentabilidad: "4.0000", sp500: "2.0000", diferencia: "2.0000" },
        empresas: [
          { ticker: "AAA", nombre: "Alfa", sector: "Technology", peso: "50.0000", rentabilidad: "20.0000", aporte: "10.0000" },
          { ticker: "BBB", nombre: "Beta", sector: "Energy", peso: "30.0000", rentabilidad: "-20.0000", aporte: "-6.0000" },
        ],
        sectores: [
          { sector: "Technology", peso: "50.0000", aporte: "10.0000" },
          { sector: "Energy", peso: "30.0000", aporte: "-6.0000" },
        ],
      })),
    );
    const { result } = await llamar("get_my_round_attribution", { strategy_id: ID, round: 4 });
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toContain(`/liga/mcp/estrategias/${ID}/atribucion?jornada=4`);
    expect(String((init.headers as Record<string, string>).Authorization).startsWith("Bearer ")).toBe(true);
    const datos = result?.structuredContent as {
      round: { round: number; return_pct: number; difference_vs_sp500_pp: number };
      companies: { ticker: string; contribution_pp: number; sector: string }[];
      sectors: { sector: string; contribution_pp: number }[];
      as_of: string;
    };
    expect(result?.isError).toBe(false);
    expect(datos.round).toMatchObject({ round: 4, return_pct: 4, difference_vs_sp500_pp: 2 });
    expect(datos.companies[0]).toMatchObject({ ticker: "AAA", contribution_pp: 10, sector: "Technology" });
    expect(datos.companies[1].contribution_pp).toBe(-6);
    expect(datos.sectors[0]).toMatchObject({ sector: "Technology", contribution_pp: 10 });
    expect(datos.as_of).toBe("2026-11-30");
  });

  it("no confirma si existe una estrategia ajena: da el mismo error que si no existiera", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
    const { result } = await llamar("get_my_strategy_detail", { strategy_id: ID });
    expect(result?.isError).toBe(true);
    expect(String(result?.structuredContent.error)).toContain("No está entre tus estrategias");
  });

  it("rechaza identificadores que no son UUID antes de llamar al backend", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const r = await llamar("get_my_strategy_detail", { strategy_id: "../../admin" });
    expect(JSON.stringify(r)).toMatch(/uuid|Invalid/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("si el backend rechaza el token, pide volver a conectar el asistente", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));
    const { result } = await llamar("get_my_league_position");
    expect(String(result?.structuredContent.error)).toContain("Vuelve a conectar");
  });

  const borrador = { name: "Poca deuda", rules: [{ clave: "deuda", params: { anios: 2 } }], weights: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 }, company_count: 5, allocation: "igual", max_per_sector: 0 };

  it("crea un borrador con el token del titular y no promete más que eso", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: ID, nombre: "Poca deuda", estado: "borrador", receta_id: 7 }), { status: 201 }));
    const { result } = await llamar("create_strategy_draft", borrador);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toContain("/liga/mcp/borradores");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-bueno");
    expect(JSON.parse(String(init.body))).toMatchObject({ nombre: "Poca deuda", reglas: [{ clave: "deuda" }], n_empresas: 5, max_por_sector: 0 });
    expect(result?.structuredContent).toMatchObject({ created: true, state: "borrador" });
    expect(String(result?.structuredContent.next_step)).toContain("borrador privado");
  });

  it("al validar, no dice que el asistente no puede crear la estrategia", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ valida: true, errores: [], catalogo_version: 1 })));
    const { name: _nombre, ...receta } = borrador;
    const { result } = await llamar("check_strategy_draft", receta);
    expect(result?.structuredContent.valid).toBe(true);
    expect(String(result?.structuredContent.next_step)).toContain("create_strategy_draft");
  });

  it("si el usuario no permitió borradores, devuelve el motivo del backend", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ detail: "No has permitido a este asistente crear borradores. Actívalo en Tu cuenta." }), { status: 403 }));
    const { result } = await llamar("create_strategy_draft", borrador);
    expect(result?.isError).toBe(true);
    expect(String(result?.structuredContent.error)).toContain("Tu cuenta");
  });

  it("no crea nada si el borrador está mal formado", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const sinNombre = await llamar("create_strategy_draft", { ...borrador, name: "" });
    expect(JSON.stringify(sinNombre)).toMatch(/name|too_small|Too small/i);
    const nombreLargo = await llamar("create_strategy_draft", { ...borrador, name: "x".repeat(29) });
    expect(JSON.stringify(nombreLargo)).toMatch(/name|too_big|Too big/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("limita las peticiones por usuario", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("[]"));
    let ultima = 200;
    for (let i = 0; i <= LIMITES_MINUTO.personalPorCuenta; i++) ultima = (await pedir("tools/call", { name: "get_my_strategies", arguments: {} }, "token-bueno")).status;
    expect(ultima).toBe(429);
  });
});
