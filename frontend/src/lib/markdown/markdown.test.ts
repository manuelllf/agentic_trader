import { describe, expect, it, vi } from "vitest";
import type { CicloAprender, MercadoAprender } from "@/lib/aprender";
import type { Articulo } from "@/lib/blog/publico";
import type { ResultadoActivos } from "@/lib/liga/activos";
import { rutaEnIngles } from "@/i18n/rutas";
import { todasLasGuias } from "@/app/(liga)/aprender/guias";
import { CALCULADORAS } from "@/app/(liga)/calculadoras/catalogo";
import { PREGUNTAS_POR_CALCULADORA } from "@/app/(liga)/calculadoras/_ui/FaqCalculadora";
import { markdownArticulo } from "./blog";
import { markdownCalculadora, markdownIndiceCalculadoras } from "./calculadoras";
import { markdownGuia } from "./guias";
import { generarLlmsTxt } from "./llms";
import { destinoMarkdown } from "./rutas";
import { traductorMarkdown } from "./traductor";

const EJEMPLO_ACTIVOS: ResultadoActivos = {
  moneda: "EUR",
  importe: 1000,
  ultimo_dato: "2026-12-14",
  activo: {
    ticker: "AAPL",
    nombre: "Apple Inc.",
    primer_dia: "2016-12-15",
    ultimo_dato: "2026-12-14",
    compra: { dia: "2020-01-02", fecha_pedida: "2020-01-02", precio: 75.0 },
    venta: { dia: "2025-01-02", fecha_pedida: "2025-01-02", precio: 243.85 },
    importe_final: 3420.5,
    ganancia: 2420.5,
    rentabilidad: 2.4205,
    rentabilidad_sin_dividendos: 2.31,
    dividendos_importe: 110.5,
    rentabilidad_usd: 2.25,
  },
  referencia: {
    ticker: "SPY",
    nombre: "SPDR S&P 500 ETF Trust",
    primer_dia: "2016-12-15",
    ultimo_dato: "2026-12-14",
    compra: { dia: "2020-01-02", fecha_pedida: "2020-01-02", precio: 324.87 },
    venta: { dia: "2025-01-02", fecha_pedida: "2025-01-02", precio: 584.64 },
    importe_final: 1980.2,
    ganancia: 980.2,
    rentabilidad: 0.9802,
    rentabilidad_sin_dividendos: 0.85,
    dividendos_importe: 130.2,
    rentabilidad_usd: 0.9,
  },
  diferencia: 1.4403,
  cambio: {
    ticker: "EURUSD=X",
    compra: { dia: "2020-01-02", tasa: 1.1193 },
    venta: { dia: "2025-01-02", tasa: 1.0321 },
    variacion: -0.0779,
  },
};

const CICLO_DEMO: CicloAprender = {
  jornada: { numero: 12, dia_base: "2026-12-04", dia_inicio: "2026-12-07", dia_fin: "2026-12-11" },
  escaneo: "2026-12-01T22:00:00Z",
  cierre_jornada: "2026-12-11T21:00:00Z",
  corte: "2026-12-12T00:00:00Z",
  cierre_cambios: "2026-12-14T14:00:00Z",
  apertura: "2026-12-14T14:30:00Z",
  premio: { visible: false },
};

const MERCADO_DEMO: MercadoAprender = {
  foto_id: 1,
  total: 5200,
  roe: { minimo: 0, maximo: 30, paso: 5, defecto: 15, pasan: [5200, 3800, 2600, 1450, 800, 420, 210] },
};

describe("destinoMarkdown", () => {
  it.each([
    ["/calculadoras.md", "/md/calculadoras"],
    ["/en/calculators.md", "/md/calculadoras"],
    ["/calculadoras/interes-compuesto.md", "/md/calculadoras/interes-compuesto"],
    ["/en/calculators/fire.md", "/md/calculadoras/fire"],
    ["/aprender/que-es-vennett.md", "/md/aprender/que-es-vennett"],
    ["/en/learn/reading-a-10-q.md", "/md/aprender/leer-un-10-q"],
    ["/blog/mi-articulo.md", "/md/blog/mi-articulo"],
    ["/en/blog/mi-articulo.md", "/md/blog/mi-articulo"],
  ])("reescribe %s a %s", (entrada, esperado) => {
    expect(destinoMarkdown(entrada)).toBe(esperado);
  });

  it.each(["/calculadoras", "/en/calculators/fire", "/cuenta.md", "/en/admin.md", "/blog/boletin/confirmar.md"])(
    "ignora %s",
    (entrada) => {
      expect(destinoMarkdown(entrada)).toBeNull();
    },
  );
});

describe("markdownIndiceCalculadoras", () => {
  it.each(["es", "en"] as const)("genera el índice en %s con las seis calculadoras", async (idioma) => {
    const t = await traductorMarkdown(idioma);
    const md = markdownIndiceCalculadoras({ idioma, t });
    const ruta = (original: string) => idioma === "en" ? rutaEnIngles(original) : original;
    expect(md).toContain(`# ${t.t("calc_indice_titulo")}`);
    expect(md).toContain(`HTML: https://vennett.app${ruta("/calculadoras")}`);
    for (const calc of CALCULADORAS) {
      expect(md).toContain(`https://vennett.app${ruta(calc.ruta)}.md`);
    }
  });

  it("omite activos en el índice cuando conActivos es false", async () => {
    const t = await traductorMarkdown("es");
    const md = markdownIndiceCalculadoras({ idioma: "es", t, conActivos: false });
    expect(md).not.toContain("/calculadoras/activos.md");
    expect(md).toContain("/calculadoras/fire.md");
  });
});

describe("markdownCalculadora", () => {
  const sinActivos = CALCULADORAS.filter((c) => c.slug !== "activos");

  it.each(sinActivos.flatMap((c) => (["es", "en"] as const).map((idioma) => [c.slug, idioma] as const)))(
    "%s en %s incluye título, ejemplo resuelto, cómo se calcula, nota y enlaces",
    async (slug, idioma) => {
      const t = await traductorMarkdown(idioma);
      const md = markdownCalculadora({ slug, idioma, t });
      expect(md).not.toBeNull();
      const texto = md as string;
      expect(texto).toContain(`## ${t.t("calc_como_titulo")}`);
      expect(texto).toContain(`## ${t.t("calc_relacionadas_titulo")}`);
      const calc = CALCULADORAS.find((c) => c.slug === slug)!;
      expect(texto).toContain(`## ${t.t("calc_faq_titulo")}`);
      for (const [q, d] of PREGUNTAS_POR_CALCULADORA[calc.clave]) {
        expect(texto).toContain(`### ${t.t(q)}`);
        expect(texto).toContain(t.t(d));
      }
      const iComo = texto.indexOf(`## ${t.t("calc_como_titulo")}`);
      const iFaq = texto.indexOf(`## ${t.t("calc_faq_titulo")}`);
      const iRel = texto.indexOf(`## ${t.t("calc_relacionadas_titulo")}`);
      expect(iFaq).toBeGreaterThan(iComo);
      expect(iFaq).toBeLessThan(iRel);
      expect(texto).not.toContain("<sup>");
      const ruta = `/calculadoras/${slug}`;
      expect(texto).toContain(`https://vennett.app${idioma === "en" ? rutaEnIngles(ruta) : ruta}`);
    },
  );

  it("interés, ahorro y FIRE no muestran la bajada ni las definiciones genéricas que la página ya no pinta", async () => {
    const t = await traductorMarkdown("es");
    const interes = markdownCalculadora({ slug: "interes-compuesto", idioma: "es", t }) as string;
    const objetivo = markdownCalculadora({ slug: "ahorro-mensual-objetivo", idioma: "es", t }) as string;
    const fire = markdownCalculadora({ slug: "fire", idioma: "es", t }) as string;
    const comisiones = markdownCalculadora({ slug: "comisiones-fondos", idioma: "es", t }) as string;
    expect(interes).not.toContain("Cuánto crece un ahorro cuando cada mes");
    expect(objetivo).not.toContain("La aportación mensual que necesitas");
    expect(objetivo).not.toContain("Las aportaciones son iguales y se hacen al final de cada mes");
    expect(fire).not.toContain("Cuánto capital necesitas para que la cartera pague");
    expect(comisiones).toContain("Compara dos comisiones anuales con la misma rentabilidad");
  });

  it("omite activos en las relacionadas de otra calculadora cuando conActivos es false", async () => {
    const t = await traductorMarkdown("es");
    const con = markdownCalculadora({ slug: "fire", idioma: "es", t, conActivos: true });
    const sin = markdownCalculadora({ slug: "fire", idioma: "es", t, conActivos: false });
    expect(con).toContain("/calculadoras/activos.md");
    expect(sin).not.toContain("/calculadoras/activos.md");
  });

  it("activos devuelve null sin ejemplo real y genera Markdown cuando tiene datos", async () => {
    const t = await traductorMarkdown("es");
    expect(markdownCalculadora({ slug: "activos", idioma: "es", t })).toBeNull();
    const md = markdownCalculadora({ slug: "activos", idioma: "es", t, ejemploActivos: EJEMPLO_ACTIVOS });
    expect(md).not.toBeNull();
    expect(md).toContain("Apple Inc. (AAPL)");
    expect(md).toContain("SPY");
    expect(md).toContain("/aprender/comparar-cartera-con-el-sp-500.md");
    expect(md).toContain(`## ${t.t("calc_faq_titulo")}`);
    for (const [q, d] of PREGUNTAS_POR_CALCULADORA.activos) {
      expect(md).toContain(`### ${t.t(q)}`);
      expect(md).toContain(t.t(d));
    }
  });

  it("devuelve null para un slug inexistente", async () => {
    const t = await traductorMarkdown("es");
    expect(markdownCalculadora({ slug: "no-existe", idioma: "es", t })).toBeNull();
  });
});

describe("markdownGuia", () => {
  it.each(todasLasGuias().flatMap((g) => (["es", "en"] as const).map((idioma) => [g.slug, idioma] as const)))(
    "genera la guía %s en %s sin etiquetas HTML",
    async (slug, idioma) => {
      const t = await traductorMarkdown(idioma);
      const md = markdownGuia({ slug, idioma, t, ciclo: CICLO_DEMO, mercado: MERCADO_DEMO });
      expect(md).not.toBeNull();
      const texto = md as string;
      expect(texto).toMatch(/^# .+/);
      expect(texto).not.toContain("<b>");
      expect(texto).not.toContain("<articulo>");
      const ruta = `/aprender/${slug}`;
      expect(texto).toContain(`HTML: https://vennett.app${idioma === "en" ? rutaEnIngles(ruta) : ruta}`);
    },
  );

  it("devuelve null para una guía inexistente", async () => {
    const t = await traductorMarkdown("es");
    expect(markdownGuia({ slug: "inexistente", idioma: "es", t })).toBeNull();
  });

  it("la guía de MCP enlaza a /mcp solo con el MCP personal activo", async () => {
    const t = await traductorMarkdown("es");
    try {
      vi.stubEnv("NEXT_PUBLIC_MCP_PERSONAL_ENABLED", "false");
      const sin = markdownGuia({ slug: "que-es-mcp", idioma: "es", t });
      expect(sin).toContain("## Qué es MCP");
      expect(sin).not.toContain("https://vennett.app/mcp");

      vi.stubEnv("NEXT_PUBLIC_MCP_PERSONAL_ENABLED", "true");
      const con = markdownGuia({ slug: "que-es-mcp", idioma: "es", t });
      expect(con).toContain("[Ver cómo conectar tu asistente](https://vennett.app/mcp)");
      const en = markdownGuia({ slug: "que-es-mcp", idioma: "en", t: await traductorMarkdown("en") });
      expect(en).toContain("https://vennett.app/en/mcp");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("markdownArticulo", () => {
  const articulo: Articulo = {
    slug: "ejemplo-boletin",
    titulo: "Cómo leer un margen operativo",
    resumen: "Qué mirar en la cuenta de resultados antes de comprar una empresa.",
    publicado_en: "2026-12-10T10:00:00Z",
    palabras: 600,
    cuerpo: "## Margen operativo\n\nTexto del artículo en Markdown.",
  };

  it.each(["es", "en"] as const)("genera el artículo en %s con título, resumen y cuerpo", async (idioma) => {
    const t = await traductorMarkdown(idioma);
    const md = markdownArticulo({ articulo, idioma, t });
    expect(md).toContain(`# ${articulo.titulo}`);
    expect(md).toContain(articulo.resumen);
    expect(md).toContain(articulo.cuerpo);
    expect(md).toContain(`HTML: https://vennett.app${idioma === "en" ? "/en" : ""}/blog/${articulo.slug}`);
  });
});

describe("generarLlmsTxt", () => {
  it("incluye activos cuando conActivos es true y lo oculta en es y en cuando es false", async () => {
    const [tEs, tEn] = await Promise.all([traductorMarkdown("es"), traductorMarkdown("en")]);
    const con = generarLlmsTxt({ articulosEs: [], articulosEn: [], tEs, tEn, conActivos: true });
    expect(con).toContain("https://vennett.app/calculadoras/activos.md");
    expect(con).toContain("https://vennett.app/en/calculators/assets.md");

    const sin = generarLlmsTxt({ articulosEs: [], articulosEn: [], tEs, tEn, conActivos: false });
    expect(sin).not.toContain("/calculadoras/activos.md");
    expect(sin).toContain("https://vennett.app/calculadoras/fire.md");
    expect(sin).toContain("https://vennett.app/en/calculators/fire.md");
  });

  it("anuncia el MCP solo cuando está encendido", async () => {
    const [tEs, tEn] = await Promise.all([traductorMarkdown("es"), traductorMarkdown("en")]);
    expect(generarLlmsTxt({ articulosEs: [], articulosEn: [], tEs, tEn })).not.toContain("/api/mcp");
    const con = generarLlmsTxt({ articulosEs: [], articulosEn: [], tEs, tEn, conMcp: true });
    expect(con).toContain("## MCP");
    expect(con).toContain("https://vennett.app/api/mcp");
    expect(con).not.toContain("/api/mcp/me");
    expect(con).not.toContain("https://vennett.app/mcp");

    const personal = generarLlmsTxt({ articulosEs: [], articulosEn: [], tEs, tEn, conMcpPersonal: true });
    expect(personal).toContain("## MCP personal");
    expect(personal).toContain("https://vennett.app/mcp");
    expect(personal).toContain("https://vennett.app/en/mcp");
  });
});
