import { afterEach, beforeEach, expect, it, vi } from "vitest";
import sitemap from "./sitemap";
import { listarPublicados } from "@/lib/blog/publico";
import { leerCiclo } from "@/lib/aprender";
import { activosDisponibles } from "@/lib/liga/activos";
import { todasLasGuias } from "@/app/(liga)/aprender/guias";
import { PANTALLAS } from "@/app/(liga)/pantallas/catalogo";
import { RUTAS_CALCULADORAS, rutaEnIngles } from "@/i18n/rutas";
import { FECHA_SITIO } from "@/lib/sitio";

vi.mock("@/lib/blog/publico", () => ({ listarPublicados: vi.fn() }));
vi.mock("@/lib/aprender", () => ({ leerCiclo: vi.fn() }));
vi.mock("@/lib/liga/activos", () => ({ activosDisponibles: vi.fn() }));
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
  vi.mocked(listarPublicados).mockReset();
  vi.mocked(leerCiclo).mockReset().mockResolvedValue(null);
  vi.mocked(activosDisponibles).mockReset().mockResolvedValue(true);
  vi.stubEnv("NEXT_PUBLIC_MCP_PERSONAL_ENABLED", "false");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const FIJAS = [
  "/", "/como-funciona", "/aprender", ...todasLasGuias().map(g => `/aprender/${g.slug}`),
  "/estrategias", "/estrategias/alpha-agente-ia", "/estrategias/omega-caidas-fuertes", "/estrategias/lambda-puntuacion",
  "/estrategias/estrategia-calidad", "/estrategias/estrategia-maduros", "/estrategias/estrategia-dividendo",
  "/estrategias/estrategia-crecimiento", "/estrategias/estrategia-balance", "/estrategias/estrategia-castigadas",
  "/estrategias/estrategia-pequenas", ...RUTAS_CALCULADORAS,
  "/screener", ...PANTALLAS.filter(p => p.disponible).map(p => `/screener/${p.slug}`),
  "/legal/aviso", "/legal/privacidad", "/legal/terminos", "/legal/cookies", "/legal/borrar-cuenta", "/liga",
  "/quienes-somos", "/politica-editorial",
];
const TOTAL_FIJAS = FIJAS.length * 2;
const TOTAL_BASE = TOTAL_FIJAS + 2;
const enIngles = (ruta: string) => `https://vennett.app${rutaEnIngles(ruta)}`;

it("lista las páginas públicas fijas sin premio en español y en inglés, y no anuncia el críptico sin acertijos publicados", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  const urls = await sitemap();
  expect(urls).toHaveLength(TOTAL_BASE);
  expect(urls.slice(0, TOTAL_FIJAS).map(item => item.url)).toEqual(FIJAS.flatMap(ruta => [`https://vennett.app${ruta}`, enIngles(ruta)]));
  expect(urls.slice(TOTAL_FIJAS).map(item => item.url)).toEqual(["https://vennett.app/blog", "https://vennett.app/en/blog"]);
  expect(urls[TOTAL_FIJAS].alternates?.languages).toEqual({ es: "https://vennett.app/blog", en: "https://vennett.app/en/blog", "x-default": "https://vennett.app/blog" });
});

it("anuncia los slugs ingleses nuevos en guías, estrategias, calculadoras y legales", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  const locs = (await sitemap()).map(item => item.url);
  for (const url of [
    "https://vennett.app/en/how-it-works", "https://vennett.app/en/about-us", "https://vennett.app/en/editorial-policy",
    "https://vennett.app/en/learn", "https://vennett.app/en/learn/what-is-vennett",
    "https://vennett.app/en/strategies", "https://vennett.app/en/strategies/alpha-ai-agent",
    "https://vennett.app/en/strategies/strategy-quality", "https://vennett.app/en/calculators",
    "https://vennett.app/en/calculators/compound-interest", "https://vennett.app/en/calculators/fund-fees",
    "https://vennett.app/en/legal/notice", "https://vennett.app/en/legal/privacy", "https://vennett.app/en/legal/terms",
    "https://vennett.app/legal/borrar-cuenta", "https://vennett.app/en/legal/delete-account",
    "https://vennett.app/screener/acciones-per-bajo-eeuu",
  ]) expect(locs).toContain(url);
  // Las pantallas no disponibles no se anuncian, igual que en sitemap-screens.xml.
  for (const url of ["https://vennett.app/screener/mejores-sp500", "https://vennett.app/en/screener/top-rated-sp500-stocks",
    "https://vennett.app/screener/peores-sp500", "https://vennett.app/en/screener/lowest-rated-sp500-stocks"]) {
    expect(locs).not.toContain(url);
  }
  for (const url of [
    "https://vennett.app/screener", "https://vennett.app/en/screener",
    "https://vennett.app/en/screener/low-pe-us-stocks",
  ]) expect(locs).toContain(url);
});

it("incluye las 7 rutas de calculadoras en español e inglés con lastModified y alternates", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  const urls = await sitemap();
  for (const ruta of RUTAS_CALCULADORAS) {
    const entradas = urls.filter(item => item.url === `https://vennett.app${ruta}` || item.url === enIngles(ruta));
    expect(entradas).toHaveLength(2);
    for (const item of entradas) {
      expect(item.lastModified).toBe(FECHA_SITIO);
      expect(item.alternates?.languages).toEqual({
        es: `https://vennett.app${ruta}`,
        en: enIngles(ruta),
        "x-default": `https://vennett.app${ruta}`,
      });
    }
  }
});

it("no lista /mcp ni /en/mcp mientras el MCP personal esté apagado", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  const urls = await sitemap();
  const locs = urls.map(item => item.url);
  expect(urls).toHaveLength(TOTAL_BASE);
  expect(locs).not.toContain("https://vennett.app/mcp");
  expect(locs).not.toContain("https://vennett.app/en/mcp");
});

it("lista /mcp y /en/mcp con alternates cuando el MCP personal está activo", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  vi.stubEnv("NEXT_PUBLIC_MCP_PERSONAL_ENABLED", "true");
  const urls = await sitemap();
  expect(urls).toHaveLength(TOTAL_BASE + 2);
  const entradas = urls.filter(
    item => item.url === "https://vennett.app/mcp" || item.url === "https://vennett.app/en/mcp",
  );
  expect(entradas.map(item => item.url)).toEqual([
    "https://vennett.app/mcp",
    "https://vennett.app/en/mcp",
  ]);
  for (const item of entradas) {
    expect(item.lastModified).toBe(FECHA_SITIO);
    expect(item.alternates?.languages).toEqual({
      es: "https://vennett.app/mcp",
      en: "https://vennett.app/en/mcp",
      "x-default": "https://vennett.app/mcp",
    });
  }
});

it("excluye /calculadoras/activos en es y en cuando no hay datos de activos", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  vi.mocked(activosDisponibles).mockResolvedValue(false);
  const urls = await sitemap();
  const locs = urls.map(item => item.url);
  expect(urls).toHaveLength(TOTAL_BASE - 2);
  expect(locs).not.toContain("https://vennett.app/calculadoras/activos");
  expect(locs).not.toContain("https://vennett.app/en/calculators/assets");
  for (const ruta of RUTAS_CALCULADORAS.filter(r => r !== "/calculadoras/activos")) {
    expect(locs).toContain(`https://vennett.app${ruta}`);
    expect(locs).toContain(enIngles(ruta));
  }
});

it("Quiénes somos y la política editorial salen en los dos idiomas, con sus alternativas", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  const urls = await sitemap();
  for (const ruta of ["/quienes-somos", "/politica-editorial"]) {
    const entradas = urls.filter(item => item.url === `https://vennett.app${ruta}` || item.url === enIngles(ruta));
    expect(entradas.map(item => item.url)).toEqual([`https://vennett.app${ruta}`, enIngles(ruta)]);
    expect(entradas[0].alternates?.languages).toEqual({ es: `https://vennett.app${ruta}`, en: enIngles(ruta), "x-default": `https://vennett.app${ruta}` });
  }
});

it("cada página pública anuncia sus dos versiones en las dos entradas", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  const urls = await sitemap();
  const liga = urls.filter(item => item.url.endsWith("/liga"));
  expect(liga.map(item => item.url)).toEqual(["https://vennett.app/liga", "https://vennett.app/en/liga"]);
  for (const item of liga) {
    expect(item.alternates?.languages).toEqual({ es: "https://vennett.app/liga", en: "https://vennett.app/en/liga", "x-default": "https://vennett.app/liga" });
  }
  expect(urls[1].url).toBe("https://vennett.app/en");
  expect(urls[1].alternates?.languages).toEqual({ es: "https://vennett.app/", en: "https://vennett.app/en", "x-default": "https://vennett.app/" });
});

it("publica artículos por idioma y solo anuncia alternates cuando el slug existe en ambos idiomas", async () => {
  vi.mocked(listarPublicados).mockImplementation(async idioma => [
    { slug: "comun", titulo: "Shared", resumen: "Summary", palabras: 200, publicado_en: "2026-01-01T00:00:00Z" },
    { slug: idioma === "es" ? "uno" : "two", titulo: "Lesson", resumen: "Summary", palabras: 200, publicado_en: "2026-01-01T00:00:00Z" },
  ]);
  const urls = await sitemap();
  expect(urls).toHaveLength(TOTAL_BASE + 4);
  expect(listarPublicados).toHaveBeenCalledWith("es");
  expect(listarPublicados).toHaveBeenCalledWith("en");
  expect(urls[TOTAL_BASE]).toEqual({ url: "https://vennett.app/blog/comun", lastModified: "2026-01-01T00:00:00Z",
    alternates: { languages: { es: "https://vennett.app/blog/comun", en: "https://vennett.app/en/blog/comun", "x-default": "https://vennett.app/blog/comun" } } });
  expect(urls[TOTAL_BASE + 1]).toEqual({ url: "https://vennett.app/blog/uno", lastModified: "2026-01-01T00:00:00Z" });
  expect(urls[TOTAL_BASE + 3]).toEqual({ url: "https://vennett.app/en/blog/two", lastModified: "2026-01-01T00:00:00Z" });
});

it("no anuncia nada del premio aunque el ciclo lo diga visible", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  vi.mocked(leerCiclo).mockResolvedValue({ premio: { visible: true } } as never);
  const urls = (await sitemap()).map(item => item.url);
  expect(urls.some(u => u.includes("premio"))).toBe(false);
});

it("conserva las páginas fijas aunque la API esté caída", async () => {
  vi.mocked(fetch).mockRejectedValue(new Error("offline"));
  vi.mocked(listarPublicados).mockImplementation(async idioma => { if (idioma === "es") throw new Error("offline"); return []; });
  const urls = await sitemap();
  expect(urls).toHaveLength(TOTAL_BASE);
  expect(urls.map(item => item.url)).not.toContain("https://vennett.app/en/criptico");
});

it("añade los archivos publicados por idioma con su fecha y excluye futuros y utilidades", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  vi.mocked(fetch).mockImplementation(async input => ({ ok: true, json: async () => [
    { numero: String(input).endsWith("=es") ? 1 : 2, fecha: "2020-01-01" },
    { numero: 3, fecha: "9999-01-01" },
  ] }) as Response);
  const urls = await sitemap();
  expect(urls).toHaveLength(TOTAL_BASE + 6);
  expect(urls.slice(-2)).toEqual([
    { url: "https://vennett.app/criptico/1", lastModified: "2020-01-01" },
    { url: "https://vennett.app/en/criptico/2", lastModified: "2020-01-01" },
  ]);
  // El archivo se anuncia en cada idioma con la fecha de su último acertijo.
  expect(urls.slice(-4, -2)).toEqual([
    { url: "https://vennett.app/criptico/archivo", lastModified: "2020-01-01" },
    { url: "https://vennett.app/en/criptico/archive", lastModified: "2020-01-01" },
  ]);
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/criptico/indice?idioma=es"), expect.anything());
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/criptico/indice?idioma=en"), expect.anything());
  expect(urls.some(item => /\/(baja|confirmar)$/.test(item.url))).toBe(false);
});

it("si el índice devuelve un error HTTP conserva solo las rutas fijas", async () => {
  vi.mocked(listarPublicados).mockResolvedValue([]);
  vi.mocked(fetch).mockResolvedValue({ ok: false, status: 503 } as Response);
  await expect(sitemap()).resolves.toHaveLength(TOTAL_BASE);
});
