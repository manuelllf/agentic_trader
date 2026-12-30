import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIMITES_MINUTO, reiniciarLimites } from "@/lib/mcp/guardas";
import { GET, POST } from "./route";

const VERSION = "2026-07-28";
const META = {
  "io.modelcontextprotocol/protocolVersion": VERSION,
  "io.modelcontextprotocol/clientInfo": { name: "prueba", version: "1" },
  "io.modelcontextprotocol/clientCapabilities": {},
};
const CABECERAS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

/** Petición de la época 2026-07-28: sin handshake, cada mensaje lleva su versión y cabeceras de enrutado. */
const moderna = (method: string, params: Record<string, unknown> = {}, extra: Record<string, string> = {}) =>
  POST(
    new Request("https://vennett.app/api/mcp", {
      method: "POST",
      headers: { ...CABECERAS, "mcp-protocol-version": VERSION, "mcp-method": method, ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}), ...extra },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
    }),
  );

const llamar = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await moderna("tools/call", { name, arguments: args });
  return { status: r.status, cuerpo: (await r.json()) as { result?: { structuredContent: Record<string, unknown>; isError?: boolean; content: { text: string }[] }; error?: { code: number; message: string } } };
};

/** Cliente de la época anterior (2025): arranca con `initialize` y no manda cabeceras de enrutado. */
const antigua = (method: string, params: Record<string, unknown> = {}) =>
  POST(new Request("https://vennett.app/api/mcp", { method: "POST", headers: { ...CABECERAS, "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));

describe("MCP público", () => {
  beforeEach(() => {
    reiniciarLimites();
    vi.stubEnv("MCP_PUBLIC_ENABLED", "true");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("está apagado salvo que se encienda", async () => {
    vi.stubEnv("MCP_PUBLIC_ENABLED", "");
    expect((await moderna("server/discover")).status).toBe(404);
    expect((await GET()).status).toBe(404);
  });

  it("GET ligero devuelve 405 con Allow: POST y el mismo cuerpo JSON-RPC", async () => {
    const r = await GET();
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(await r.json()).toEqual({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
  });

  it("las herramientas de screener y liga usan AbortSignal.timeout en fetch", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new DOMException("timeout", "TimeoutError"));
    const pantallas = await llamar("list_stock_screens");
    expect(pantallas.cuerpo.result?.isError).toBe(true);
    const liga = await llamar("get_league_standings");
    expect(liga.cuerpo.result?.isError).toBe(true);
    const hist = await llamar("get_house_round_history");
    expect(hist.cuerpo.result?.isError).toBe(true);
    for (const [, init] of fetchMock.mock.calls) {
      expect((init as RequestInit | undefined)?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("se descubre sin handshake y anuncia herramientas", async () => {
    const r = await moderna("server/discover");
    const cuerpo = await r.json();
    expect(r.status).toBe(200);
    expect(cuerpo.result.supportedVersions).toContain(VERSION);
    expect(cuerpo.result.capabilities.tools).toBeDefined();
  });

  it("sigue sirviendo a los clientes de 2025 con initialize", async () => {
    const r = await antigua("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "viejo", version: "1" } });
    expect(r.status).toBe(200);
    const texto = await r.text();
    expect(texto).toContain("vennett-public");
  });

  it("lista las once herramientas, todas de solo lectura", async () => {
    const cuerpo = await (await moderna("tools/list")).json();
    const tools = cuerpo.result.tools as { name: string; title: string; annotations: { title?: string } }[];
    // El directorio de Claude lee el título en las anotaciones, no solo en la herramienta.
    expect(tools.filter((t) => !t.title || t.annotations.title !== t.title).map((t) => t.name)).toEqual([]);
    expect(tools.map((t) => t.name)).toEqual([
      "get_league_standings", "get_house_strategies", "run_financial_calculator",
      "search_blog_articles", "get_blog_article", "get_glossary_guide",
      "get_strategy_catalog", "check_strategy_draft",
      "list_stock_screens", "get_stock_screen", "get_house_round_history",
    ]);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    }
  });

  it("describe cada argumento en tools/list, tambien los anidados", async () => {
    const cuerpo = await (await moderna("tools/list")).json();
    const tools = cuerpo.result.tools as { name: string; inputSchema: Record<string, unknown> }[];
    const faltan: string[] = [];
    // Exige descripcion en properties, items y additionalProperties con forma de esquema.
    // Las ramas de anyOf quedan fuera: ya las describe el valor que las envuelve.
    const descripcion = (nodo: unknown) => (nodo as { description?: unknown } | null)?.description;
    const revisar = (nodo: unknown, ruta: string): void => {
      if (!nodo || typeof nodo !== "object") return;
      const e = nodo as Record<string, unknown>;
      for (const [clave, valor] of Object.entries((e.properties as Record<string, unknown> | undefined) ?? {})) {
        if (typeof descripcion(valor) !== "string" || !(descripcion(valor) as string).trim()) faltan.push(`${ruta}.${clave}`);
        revisar(valor, `${ruta}.${clave}`);
      }
      for (const parte of ["items", "additionalProperties"] as const) {
        const hijo = e[parte];
        if (hijo && typeof hijo === "object") {
          if (typeof descripcion(hijo) !== "string" || !(descripcion(hijo) as string).trim()) faltan.push(`${ruta}.${parte}`);
          revisar(hijo, `${ruta}.${parte}`);
        }
      }
    };
    for (const t of tools) revisar(t.inputSchema, t.name);
    expect(faltan).toEqual([]);
  });

  it("rechaza las suscripciones sin dejar la conexión abierta", async () => {
    const r = await moderna("subscriptions/listen", { notifications: { toolsListChanged: true } });
    const cuerpo = await Promise.race([r.text(), new Promise<string>((ok) => setTimeout(() => ok("ABIERTA"), 1500))]);
    expect(cuerpo).not.toBe("ABIERTA");
    expect(cuerpo).toContain("error");
  });

  it("un lote que cancela su propia petición termina", async () => {
    const lote = (mensajes: unknown[]) => POST(new Request("https://vennett.app/api/mcp", { method: "POST", headers: { ...CABECERAS, "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify(mensajes) }));
    const cancelar = { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 8 } };
    const lista = { jsonrpc: "2.0", id: 8, method: "tools/list" };
    const leer = async (r: Response) => Promise.race([r.text(), new Promise<string>((ok) => setTimeout(() => ok("ABIERTA"), 1500))]);
    const solo = await lote([lista, cancelar]);
    expect(await leer(solo)).toBe("");
    expect(solo.status).toBe(202);
    expect(await leer(await lote([lista, cancelar, { jsonrpc: "2.0", id: 9, method: "ping" }]))).toContain('"id":9');
  });

  it("un lote normal con tools/list y tools/call responde a todo", async () => {
    const r = await POST(new Request("https://vennett.app/api/mcp", {
      method: "POST",
      headers: { ...CABECERAS, "mcp-protocol-version": "2025-06-18" },
      body: JSON.stringify([
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "run_financial_calculator", arguments: { calculator: "compound_interest", monthly_contribution: 200, annual_rate_pct: 7, years: 30 } } },
      ]),
    }));
    const texto = await r.text();
    expect(r.status, texto).toBe(200);
    // El lote responde en SSE: cada respuesta va en un evento data:.
    const cuerpo = texto.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5).trim()) as { id: unknown; result?: { tools?: unknown[]; structuredContent?: Record<string, unknown> } });
    expect(cuerpo.map((m) => m.id)).toEqual([1, 2]);
    expect((cuerpo[0].result?.tools ?? []).length).toBeGreaterThan(0);
    expect((cuerpo[1].result?.structuredContent as Record<string, number>)?.total_contributed).toBe(72000);
  });

  it("un lote vacío no deja la conexión abierta", async () => {
    const r = await POST(new Request("https://vennett.app/api/mcp", {
      method: "POST",
      headers: { ...CABECERAS, "mcp-protocol-version": "2025-06-18" },
      body: "[]",
    }));
    const cuerpo = await Promise.race([r.text(), new Promise<string>((ok) => setTimeout(() => ok("ABIERTA"), 1500))]);
    expect(cuerpo).not.toBe("ABIERTA");
    expect(r.status, cuerpo).toBe(400);
    expect(cuerpo).toContain("error");
  });

  it("rechaza cabeceras de enrutado que no coinciden con el cuerpo", async () => {
    const r = await moderna("tools/list", {}, { "mcp-method": "tools/call" });
    expect(r.status).toBe(400);
  });

  it("rechaza argumentos fuera de esquema", async () => {
    const limite = await llamar("get_league_standings", { limit: 500 });
    expect(limite.cuerpo.result?.isError ?? true).toBe(true);
    expect(JSON.stringify(limite.cuerpo)).toContain("limit");
    const extra = await llamar("get_blog_article", { slug: "a", extra: 1 });
    expect(extra.cuerpo.result?.isError ?? true).toBe(true);
    const slugMalo = await llamar("get_blog_article", { slug: "../etc" });
    expect(slugMalo.cuerpo.result?.isError ?? true).toBe(true);
  });

  it("calcula el interés compuesto con aviso y fuente", async () => {
    const { cuerpo } = await llamar("run_financial_calculator", { calculator: "compound_interest", monthly_contribution: 200, annual_rate_pct: 7, years: 30 });
    const datos = cuerpo.result?.structuredContent as Record<string, number | string>;
    expect(cuerpo.result?.isError).toBe(false);
    expect(datos.total_contributed).toBe(72000);
    expect(datos.final_amount).toBeGreaterThan(200000);
    expect(datos.source_url).toBe("https://vennett.app/calculadoras/interes-compuesto");
    expect(String(datos.disclaimer)).toContain("paper trading");
  });

  it("avisa de lo que falta en una calculadora", async () => {
    const { cuerpo } = await llamar("run_financial_calculator", { calculator: "fund_fees", years: 30 });
    expect(cuerpo.result?.isError).toBe(true);
    expect(String(cuerpo.result?.structuredContent.error)).toContain("fee_a_pct");
  });

  it("busca en el blog", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([
        { slug: "regla-4-fire", titulo: "La regla del 4 %", resumen: "De dónde sale", publicado_en: "2026-12-15", palabras: 900 },
        { slug: "otro", titulo: "Otro", resumen: "Nada", publicado_en: "2026-12-14", palabras: 400 },
      ])),
    );
    const { cuerpo } = await llamar("search_blog_articles", { query: "regla" });
    const datos = cuerpo.result?.structuredContent as { total_matches: number; articles: { markdown_url: string }[] };
    expect(datos.total_matches).toBe(1);
    expect(datos.articles[0].markdown_url).toBe("https://vennett.app/blog/regla-4-fire.md");
  });

  it("la clasificación no devuelve alias ni identificadores", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        temporada: { id: 1, nombre: "Temporada 1", cuenta: false, estado: "abierta", n_jornadas: 4 },
        total: 1,
        sp_temporada: "1.0000",
        filas: [{
          posicion: 1, equipo: { id: "uuid-secreto", nombre: "Mi estrategia", casa: null, autor: "alias-privado" },
          jornadas: 1, dif_sp: 0.5,
          acumulado: { rentabilidad: "2.0000", sp500: "1.0000", diferencia_pp: "1.0000", hasta: "2026-12-12", periodos: 1, incompleta: false },
        }],
      })),
    );
    const { cuerpo } = await llamar("get_league_standings");
    const texto = JSON.stringify(cuerpo);
    expect(texto).not.toContain("alias-privado");
    expect(texto).not.toContain("uuid-secreto");
    const fila = (cuerpo.result?.structuredContent.standings as Record<string, unknown>[])[0];
    expect(fila.return_pct).toBe(2);
    expect(fila).not.toHaveProperty("points");
    expect(fila).not.toHaveProperty("won");
  });

  it("lista las guías y devuelve una en Markdown, en los dos idiomas", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 500 }));
    const lista = await llamar("get_glossary_guide");
    const guias = lista.cuerpo.result?.structuredContent.guides as { title: string }[];
    expect(guias.length).toBeGreaterThan(15);
    expect(guias.every((g) => g.title.length > 3 && !g.title.startsWith("learn_"))).toBe(true);
    for (const lang of ["es", "en"]) {
      const una = await llamar("get_glossary_guide", { slug: "que-es-el-drawdown", lang });
      expect(una.cuerpo.result?.structuredContent.found).toBe(true);
      expect(String(una.cuerpo.result?.structuredContent.markdown).length).toBeGreaterThan(500);
    }
    expect((await llamar("get_glossary_guide", { slug: "no-existe" })).cuerpo.result?.isError).toBe(true);
  });

  it("da el catálogo de reglas tal como lo manda el backend", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ version: 3, reglas: [{ clave: "barata", titulo: "Que no esté cara", parametros: [] }], n_empresas: [3, 5, 7, 10] })),
    );
    const { cuerpo } = await llamar("get_strategy_catalog", { lang: "en" });
    const datos = cuerpo.result?.structuredContent as { catalog_version: number; catalog: { reglas: { clave: string }[] } };
    expect(datos.catalog_version).toBe(3);
    expect(datos.catalog.reglas[0].clave).toBe("barata");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/liga/catalogo");
    expect((init.headers as Record<string, string>)["Accept-Language"]).toBe("en");
  });

  it("lista el screener y devuelve una lista por slug en español o inglés", async () => {
    const meta = {
      clave: "acciones-per-bajo-eeuu", slug_es: "acciones-per-bajo-eeuu", slug_en: "low-pe-us-stocks",
      familia: "combinada", titulo_es: "PER bajo", titulo_en: "Low P/E",
      regla_es: "PER entre 1 y 70", regla_en: "P/E between 1 and 70",
      orden_es: "PER ascendente", orden_en: "Ascending P/E", disponible: true, relacionadas: [],
    };
    const fila = {
      ticker: "AAA", nombre: "Alfa Inc.", sector: "Technology", nota: 70.125, nota_previa: 60,
      delta: 10.125, nueva: true, per: 12.5, per_percentil: 10, metricas: { beneficio_neto: "43434000000", nota_rara: "x" },
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/liga/publico/pantallas")) {
        return new Response(JSON.stringify({ ultimo_escaneo: "2026-11-30", pantallas: [{ ...meta, resumen: { total_pasan: 25 } }] }));
      }
      return new Response(JSON.stringify({
        pantalla: meta,
        snapshot: {
          scan_fecha: "2026-11-30", scan_at: "2026-11-30T23:00:00Z",
          resumen: { total_puntuadas: 100, total_pasan: 25, per_mediana: 14, total_entradas: 1, total_salidas: 2 },
          filas: [fila], entradas: [fila], salidas: [],
        },
      }));
    });
    const lista = await llamar("list_stock_screens", { lang: "en" });
    const datosLista = lista.cuerpo.result?.structuredContent as { screens: { slug: string; passing: number; url: string }[]; as_of: string; source_url: string };
    expect(lista.cuerpo.result?.isError).toBe(false);
    expect(datosLista.screens).toHaveLength(1);
    expect(datosLista.screens[0].slug).toBe("low-pe-us-stocks");
    expect(datosLista.screens[0].passing).toBe(25);
    expect(datosLista.screens[0].url).toBe("https://vennett.app/en/screener/low-pe-us-stocks");
    expect(datosLista.as_of).toBe("2026-11-30");

    const una = await llamar("get_stock_screen", { slug: "acciones-per-bajo-eeuu", limit: 5 });
    const datosUna = una.cuerpo.result?.structuredContent as {
      found: boolean; title: string; scan_date: string;
      rows: { ticker: string; score: number; metrics: Record<string, unknown> }[];
      entries: { ticker: string }[]; summary: { total_passing: number };
    };
    expect(una.cuerpo.result?.isError).toBe(false);
    expect(datosUna.found).toBe(true);
    expect(datosUna.title).toBe("PER bajo");
    expect(datosUna.scan_date).toBe("2026-11-30");
    expect(datosUna.summary.total_passing).toBe(25);
    expect(datosUna.rows[0].ticker).toBe("AAA");
    expect(datosUna.rows[0].score).toBe(70.13);
    expect(datosUna.rows[0].metrics.beneficio_neto).toBe(43434000000);
    expect(datosUna.rows[0].metrics.nota_rara).toBe("x");
    expect(datosUna.entries[0].ticker).toBe("AAA");
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes("/liga/publico/pantallas/acciones-per-bajo-eeuu"))).toBe(true);

    const enIngles = await llamar("get_stock_screen", { slug: "low-pe-us-stocks", lang: "en" });
    expect(enIngles.cuerpo.result?.structuredContent.title).toBe("Low P/E");
    expect(enIngles.cuerpo.result?.structuredContent.source_url).toBe("https://vennett.app/en/screener/low-pe-us-stocks");

    const desconocida = await llamar("get_stock_screen", { slug: "no-existe" });
    expect(desconocida.cuerpo.result?.isError).toBe(true);
    expect(desconocida.cuerpo.result?.structuredContent.found).toBe(false);
  });

  it("devuelve el historial de la casa jornada a jornada, sin alias ni carteras", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        temporada: { nombre: "Temporada 1" },
        jornadas: [{
          numero: 4, dia_base: "2026-11-02", dia_fin: "2026-11-30", sp500: "2.0000",
          estrategias: [
            { clave: "alpha", nombre: "Alpha", rentabilidad: "4.5000", diferencia: "2.5000", autor: "alias-privado" },
            { clave: "omega", nombre: "Omega", rentabilidad: "-1.2500", diferencia: "-3.2500" },
          ],
        }],
      })),
    );
    const { cuerpo } = await llamar("get_house_round_history", { limit: 1, lang: "en" });
    expect(cuerpo.result?.isError).toBe(false);
    expect(JSON.stringify(cuerpo)).not.toContain("alias-privado");
    const datos = cuerpo.result?.structuredContent as {
      season: string; as_of: string; source_url: string;
      rounds: { round: number; sp500_return_pct: number; house_strategies: { strategy: string; return_pct: number; difference_vs_sp500_pp: number }[] }[];
    };
    expect(datos.season).toBe("Temporada 1");
    expect(datos.source_url).toBe("https://vennett.app/en/liga");
    expect(datos.as_of).toBe("2026-11-30");
    expect(datos.rounds).toHaveLength(1);
    expect(datos.rounds[0].round).toBe(4);
    expect(datos.rounds[0].sp500_return_pct).toBe(2);
    expect(datos.rounds[0].house_strategies[0]).toMatchObject({ strategy: "alpha", return_pct: 4.5, difference_vs_sp500_pp: 2.5 });
    expect(datos.rounds[0].house_strategies[1].return_pct).toBe(-1.25);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/liga/publico/historial-casa?limite=1");
  });

  it("comprueba un borrador sin guardar nada y da el enlace solo si vale", async () => {
    const borrador = { idea: "empresas con poca deuda", rules: [{ clave: "deuda", params: { anios: 2 } }], weights: { negocio: 25, precio: 25, deuda: 25, pronto: 25, pregunta: 0 }, company_count: 5, allocation: "igual", max_per_sector: 0 };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ valida: true, errores: [], catalogo_version: 3 })));
    const ok = (await llamar("check_strategy_draft", borrador)).cuerpo.result?.structuredContent as { valid: boolean; create_url: string };
    expect(ok.valid).toBe(true);
    expect(ok.create_url).toBe("https://vennett.app/crear?idea=empresas%20con%20poca%20deuda");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/liga/catalogo/validar");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toMatchObject({ reglas: [{ clave: "deuda", params: { anios: 2 } }], n_empresas: 5, reparto: "igual", max_por_sector: 0 });
    expect(init.headers).not.toHaveProperty("Authorization");

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ valida: false, errores: ["Quita una regla"], catalogo_version: 3 })));
    const mal = (await llamar("check_strategy_draft", borrador)).cuerpo.result?.structuredContent as { valid: boolean; errors: string[]; create_url?: string };
    expect(mal.valid).toBe(false);
    expect(mal.errors).toEqual(["Quita una regla"]);
    expect(mal.create_url).toBeUndefined();
  });

  it("rechaza borradores mal formados antes de llamar al backend", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const sinPesos = await llamar("check_strategy_draft", { rules: [], company_count: 5, allocation: "igual", max_per_sector: 0 });
    expect(sinPesos.cuerpo.result?.isError ?? true).toBe(true);
    const pesoRaro = await llamar("check_strategy_draft", { rules: [], weights: { inventado: 1 }, company_count: 5, allocation: "igual", max_per_sector: 0 });
    expect(pesoRaro.cuerpo.result?.isError ?? true).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rechaza orígenes ajenos y frena las ráfagas", async () => {
    expect((await moderna("server/discover", {}, { origin: "https://malo.example" })).status).toBe(403);
    expect((await moderna("server/discover", {}, { origin: "https://vennett.app" })).status).toBe(200);
    reiniciarLimites();
    let ultima = 200;
    for (let i = 0; i <= LIMITES_MINUTO.publicoPorIp; i++) ultima = (await moderna("server/discover", {}, { "x-forwarded-for": "1.2.3.4" })).status;
    expect(ultima).toBe(429);
  });

  it("deja trabajar a muchos usuarios de un asistente que comparten IP", async () => {
    // Cincuenta usuarios con cuatro peticiones cada uno (inicio, aviso, lista y llamada) en el mismo minuto.
    const estados = new Set<number>();
    for (let i = 0; i < 200; i++) estados.add((await moderna("server/discover", {}, { "x-forwarded-for": "160.79.104.10" })).status);
    expect([...estados]).toEqual([200]);
  });

  it("corta los cuerpos grandes", async () => {
    const r = await POST(new Request("https://vennett.app/api/mcp", { method: "POST", headers: CABECERAS, body: JSON.stringify({ x: "a".repeat(20000) }) }));
    expect(r.status).toBe(413);
  });
});
