import { describe, expect, it } from "vitest";
import { ENLACES_LEGALES, GRUPOS_PIE, MENU_PUBLICO, conMarcoPublico, gruposPie, hrefCrear, hrefCrearConEstilo, hrefPublico, seccionActiva } from "./enlacesPublicos";

describe("menú público", () => {
  it("tiene las ocho entradas de la maqueta, en su orden, y el Boletín sigue en /blog", () => {
    expect(MENU_PUBLICO.map((m) => m.id)).toEqual(
      ["inicio", "estrategias", "clasificacion", "aprender", "boletin", "criptico", "calculadoras", "pantallas"]);
    expect(MENU_PUBLICO.map((m) => m.ruta)).toEqual(
      ["/", "/estrategias", "/liga", "/aprender", "/blog", "/criptico", "/calculadoras", "/screener"]);
  });

  it("pone /en delante de cualquier ruta en inglés sin duplicarlo", () => {
    expect(hrefPublico("/", "es")).toBe("/");
    expect(hrefPublico("/", "en")).toBe("/en");
    expect(hrefPublico("/blog", "en")).toBe("/en/blog");
    expect(hrefPublico("/en/blog", "en")).toBe("/en/blog");
    expect(hrefPublico("/en/blog", "es")).toBe("/blog");
    expect(hrefPublico("/calculadoras/fire", "en")).toBe("/en/calculators/fire");
    expect(hrefPublico("/screener", "en")).toBe("/en/screener");
    expect(hrefPublico("/calculadoras/interes-compuesto", "en")).toBe("/en/calculators/compound-interest");
    expect(hrefPublico("/criptico/12", "en")).toBe("/en/criptico/12");
    expect(hrefPublico("/criptico/archivo", "en")).toBe("/en/criptico/archive");
    expect(hrefPublico("/en/criptico/archive", "es")).toBe("/criptico/archivo");
    expect(hrefPublico("/blog/boletin/baja", "en")).toBe("/en/blog/newsletter/unsubscribe");
    expect(hrefPublico("/privadas", "en")).toBe("/privadas");
    expect(hrefPublico("/crear", "en")).toBe("/crear");
  });

  it("conserva la query y el fragmento al poner el idioma", () => {
    expect(hrefPublico("/registrar?next=%2Fcrear", "en")).toBe("/en/sign-up?next=%2Fcrear");
    expect(hrefPublico("/en/sign-up?next=%2Fcrear", "es")).toBe("/registrar?next=%2Fcrear");
    expect(hrefPublico("/estrategias#casa", "en")).toBe("/en/strategies#casa");
    expect(hrefPublico("/crear?idea=a", "en")).toBe("/crear?idea=a");
  });

  it("el enlace de crear y el de crear con estilo conservan el destino en los dos idiomas", () => {
    expect(hrefCrear("es")).toBe("/registrar?next=/crear");
    expect(hrefCrear("en")).toBe("/en/sign-up?next=/crear");
    expect(hrefCrearConEstilo("dividendo", "es")).toBe("/registrar?next=%2Fcrear%3Festilo%3Ddividendo");
    expect(hrefCrearConEstilo("dividendo", "en")).toBe("/en/sign-up?next=%2Fcrear%3Festilo%3Ddividendo");
  });

  it("marca la sección de la página, con o sin idioma, y ninguna en las demás", () => {
    expect(seccionActiva("/")).toBe("inicio");
    expect(seccionActiva("/en")).toBe("inicio");
    expect(seccionActiva("/estrategias/alpha-agente-ia")).toBe("estrategias");
    expect(seccionActiva("/en/blog/mi-articulo")).toBe("boletin");
    expect(seccionActiva("/criptico/archivo/")).toBe("criptico");
    expect(seccionActiva("/calculadoras/fire")).toBe("calculadoras");
    expect(seccionActiva("/screener")).toBe("pantallas");
    expect(seccionActiva("/en/screener/low-pe-us-stocks")).toBe("pantallas");
    expect(seccionActiva("/liga")).toBe("clasificacion");
    expect(seccionActiva("/quienes-somos")).toBeNull();
    expect(seccionActiva("/legal/aviso")).toBeNull();
  });
});

describe("pie público", () => {
  it("tiene cuatro grupos", () => {
    expect(GRUPOS_PIE.map((g) => g.clave)).toEqual([
      "publico_pie_grupo_vennett", "publico_pie_grupo_estrategias", "publico_pie_grupo_aprender", "publico_pie_grupo_calculadoras",
    ]);
  });

  it("enlaza las seis calculadoras a sus rutas", () => {
    const calculadoras = GRUPOS_PIE.find((g) => g.clave === "publico_pie_grupo_calculadoras");
    expect(calculadoras?.enlaces.map((e) => e.ruta)).toEqual([
      "/calculadoras/interes-compuesto", "/calculadoras/ahorro-mensual-objetivo", "/calculadoras/fire",
      "/calculadoras/comisiones-fondos", "/calculadoras/rentabilidad-anualizada", "/calculadoras/activos",
    ]);
  });

  it("enlaza las tres de la casa por su nombre y los siete estilos por su título", () => {
    const todas = GRUPOS_PIE.find((g) => g.clave === "publico_pie_grupo_estrategias")?.enlaces ?? [];
    const casa = todas.slice(0, 3);
    expect(casa.map((e) => e.etiqueta)).toEqual(["Alpha", "Omega", "Lambda"]);
    expect(casa.every((e) => !e.traducir && e.ruta.startsWith("/estrategias/"))).toBe(true);
    const estilos = todas.slice(3);
    expect(estilos).toHaveLength(7);
    expect(estilos[0]).toMatchObject({ ruta: "/estrategias/estrategia-calidad", etiqueta: "builder_style_calidad_titulo" });
  });

  it("lleva lo legal aparte", () => {
    expect(ENLACES_LEGALES.map((e) => e.ruta)).toEqual(["/legal/terminos", "/legal/privacidad", "/legal/cookies", "/legal/aviso"]);
  });

  it("enlaza las ligas privadas en el grupo Vennett", () => {
    const grupo = GRUPOS_PIE.find((g) => g.clave === "publico_pie_grupo_vennett");
    expect(grupo?.enlaces.map((e) => [e.ruta, e.etiqueta])).toContainEqual(["/privadas", "publico_pie_privadas"]);
  });

  it("incluye el servidor MCP en el grupo Vennett solo cuando está activo", () => {
    const con = gruposPie(true, true).find((g) => g.clave === "publico_pie_grupo_vennett");
    expect(con?.enlaces.map((e) => [e.ruta, e.etiqueta])).toContainEqual(["/mcp", "publico_pie_servidor_mcp"]);
    const sin = gruposPie(true, false).find((g) => g.clave === "publico_pie_grupo_vennett");
    expect(sin?.enlaces.map((e) => e.ruta)).not.toContain("/mcp");
  });
});

describe("páginas de la liga con cabecera y pie públicos", () => {
  it("incluye lo público y las calculadoras, en los dos idiomas, y deja fuera la app", () => {
    for (const ruta of ["/estrategias", "/en/strategies/alpha-ai-agent", "/aprender/crear-tu-estrategia", "/legal/terminos",
      "/como-funciona", "/quienes-somos", "/politica-editorial", "/calculadoras", "/en/calculators/fire",
      "/mcp", "/en/mcp", "/contacto", "/en/contact"]) {
      expect(conMarcoPublico(ruta), ruta).toBe(true);
    }
    for (const ruta of ["/", "/liga", "/mias", "/cuenta", "/entrar", "/crear", "/privadas", "/asistentes"]) {
      expect(conMarcoPublico(ruta), ruta).toBe(false);
    }
  });
});
