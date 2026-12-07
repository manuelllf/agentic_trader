import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

it("mantiene las salidas del estado vac?o de Liga", () => {
  const pagina = leer("./liga/page.tsx");
  expect(pagina).toContain('scroll liga-escritorio');
  expect(pagina).toContain('t("league_crear_estrategia")');
  expect(pagina).toContain('t("league_entrar")');
});

it("conserva toda la gesti?n privada: copiar, cambiar código, expulsar y salir", () => {
  // La gestión vive en la hoja de miembros (Hojas.tsx) y las acciones en la página del detalle.
  const pagina = leer("./privadas/[id]/page.tsx") + leer("./privadas/Hojas.tsx");
  for (const accion of ["clipboard.writeText", "rotarCodigoLiga(id)", "expulsarDeLiga(id, alias)", "salirLiga(id)"]) {
    expect(pagina).toContain(accion);
  }
  expect(pagina).toContain("ListaRanking");
});

it("usa el corte de escritorio en 1024 px en la base, Liga, Ficha y páginas públicas", () => {
  for (const hoja of ["./liga.css", "./_ui/acceso-v3.css", "./_ui/paginas.css", "./liga/ranking.css", "./ficha/[id]/ficha.css"]) {
    const css = leer(hoja);
    expect(css).not.toMatch(/880px|879px/);
    expect(css).toContain("min-width: 1024px");
  }
});
