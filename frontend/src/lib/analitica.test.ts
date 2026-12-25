import { describe, expect, it } from "vitest";
import { dejarPasar } from "./analitica";

describe("dejarPasar", () => {
  it.each([
    "https://vennett.app/",
    "/liga",
    "/liga?vista=tabla",
    "/liga/",
    "/como-funciona",
    "/aprender",
    "/aprender/que-pasa-al-cierre",
    "/entrar?next=%2Fliga",
    "/registrar",
    "/recuperar",
    "/legal/terminos",
    "/blog",
    "/blog/un-articulo",
    "/en/blog",
    "/en/blog/an-article",
    "/criptico",
    "/criptico/7",
    "/en/criptico",
    "/en/criptico/7",
    "/criptico/archivo",
    "/en/criptico/archive",
    "/quienes-somos",
    "/politica-editorial",
    "/en/about-us",
    "/en/editorial-policy",
    "/contacto",
    "/en/contact",
    "/en",
    "/en/liga",
    "/en/how-it-works",
    "/en/learn/what-happens-at-close",
    "/en/legal/terms",
    "/en/sign-in?next=%2Fliga",
    "/calculadoras",
    "/en/calculators",
    "/calculadoras/interes-compuesto",
    "/en/calculators/compound-interest",
    "/calculadoras/ahorro-mensual-objetivo",
    "/en/calculators/monthly-savings-goal",
    "/calculadoras/fire",
    "/en/calculators/fire",
    "/calculadoras/comisiones-fondos",
    "/en/calculators/fund-fees",
    "/calculadoras/rentabilidad-anualizada",
    "/en/calculators/annualized-return",
    "/calculadoras/activos",
    "/en/calculators/assets",
    "/screener",
    "/screener/semiconductores-baratas-sector",
    "/en/screener",
    "/en/screener/cheapest-semiconductor-stocks-vs-sector",
    "/estrategias",
    "/estrategias/alpha-agente-ia",
    "/en/strategies",
    "/en/strategies/alpha-ai-agent",
    "/mcp",
    "/en/mcp",
  ])("permite la ruta pública %s", (url) => {
    expect(dejarPasar({ type: "pageview", url })).not.toBeNull();
  });

  it.each([
    "/cuenta",
    "/cuenta/borrar",
    "/mias",
    "/privadas/1",
    "/crear/1",
    "/completar",
    "/auth/callback",
    "/confirmar?token=x",
    "/restablecer?token=x",
    "/cambiar-clave",
    "/avisos-alta",
    "/muestrario",
    "/admin",
    "/admin/liga/usuarios",
    "/api/algo",
    "/legal",
    "/blog/boletin",
    "/blog/boletin/confirmar?token=x",
    "/en/blog/newsletter",
    "/en/blog/newsletter/unsubscribe?token=x",
    "/criptico/confirmar?token=x",
    "/criptico/baja?token=x",
    "/en/criptico/unsubscribe?token=x",
    "/en/criptico/confirm",
    "/criptico/abc",
    "/criptico/7/8",
    "/en/cuenta",
    "/en/mias",
    "/en/admin",
    "/en/legal",
    "/en/learn/uno/dos",
    "/no-existe",
    "/aprender/uno/dos",
    "/calculadoras/otra",
    "/en/calculators/otra",
    "/calculadoras/fire/extra",
    "/ficha/abc123",
  ])("descarta la ruta privada o desconocida %s", (url) => {
    expect(dejarPasar({ type: "pageview", url })).toBeNull();
  });

  it("elimina la query y el fragmento y conserva el tipo", () => {
    expect(dejarPasar({ type: "pageview", url: "https://vennett.app/liga?vista=tabla#x" }))
      .toEqual({ type: "pageview", url: "https://vennett.app/liga" });
  });

  it("conserva la URL absoluta de la portada", () => {
    expect(dejarPasar({ type: "pageview", url: "https://vennett.app/" }))
      .toEqual({ type: "pageview", url: "https://vennett.app/" });
  });
});
