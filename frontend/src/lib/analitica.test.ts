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
    "/en/criptico/archivo",
    "/quienes-somos",
    "/politica-editorial",
    "/en/quienes-somos",
    "/en/politica-editorial",
    "/en",
    "/en/liga",
    "/en/como-funciona",
    "/en/aprender/que-pasa-al-cierre",
    "/en/legal/terminos",
    "/en/entrar?next=%2Fliga",
    "/calculadoras",
    "/en/calculadoras",
    "/calculadoras/interes-compuesto",
    "/en/calculadoras/interes-compuesto",
    "/calculadoras/ahorro-mensual-objetivo",
    "/en/calculadoras/ahorro-mensual-objetivo",
    "/calculadoras/fire",
    "/en/calculadoras/fire",
    "/calculadoras/comisiones-fondos",
    "/en/calculadoras/comisiones-fondos",
    "/calculadoras/rentabilidad-anualizada",
    "/en/calculadoras/rentabilidad-anualizada",
    "/calculadoras/activos",
    "/en/calculadoras/activos",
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
    "/en/blog/boletin/baja?token=x",
    "/criptico/confirmar?token=x",
    "/criptico/baja?token=x",
    "/en/criptico/baja?token=x",
    "/en/criptico/confirmar",
    "/criptico/abc",
    "/criptico/7/8",
    "/en/cuenta",
    "/en/mias",
    "/en/admin",
    "/en/legal",
    "/en/aprender/uno/dos",
    "/no-existe",
    "/aprender/uno/dos",
    "/calculadoras/otra",
    "/en/calculadoras/otra",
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
