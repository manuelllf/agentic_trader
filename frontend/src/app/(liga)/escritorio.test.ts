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

it("el halo del detalle de Mías queda dentro de su bloque", () => {
  const css = leer("./mias/mias.css");
  const bloque = css.match(/\.lg \.mi \.mi-detalle\s*\{([^}]*)\}/);
  expect(bloque?.[1]).toContain("position: relative");
});

it("los grupos de transición del lateral y el marco no se animan", () => {
  const css = leer("./privadas/privadas.css");
  for (const nombre of ["rl-menu", "rl-marco", "rl-fin"]) {
    expect(css).toMatch(new RegExp(`view-transition-group\\(${nombre}\\)[\\s\\S]{0,80}animation:\\s*none`));
  }
  expect(css).toMatch(/\.lg \.rl \{[^}]*view-transition-name: rl-menu/);
  expect(css).toMatch(/\.lg \.rl-marco \{[^}]*view-transition-name: rl-marco/);
  expect(css).toMatch(/\.lg \.rl-fin \{[^}]*view-transition-name: rl-fin/);
});

it("con movimiento reducido tampoco se animan el marco ni el fin del lateral", () => {
  const css = leer("./_ui/lateral.css");
  const bloque = css.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/);
  expect(bloque?.[1]).toContain(".rl-marco");
  expect(bloque?.[1]).toContain(".rl-fin");
});

it("la zona sin borde de Privadas cuelga del maestro, no de cualquier grupo", () => {
  const css = leer("./_ui/lateral.css");
  expect(css).toContain(".pv-maestro .pv-grupo-lista");
  expect(css).not.toContain(", .pv-grupo-lista,");
});

it("la fase Firmar pierde el borde de su panel derecho y no quedan selectores vacíos", () => {
  const css = leer("./_ui/lateral.css");
  expect(css).toContain(".cr-firmar-lateral .cr-panel-derecho");
  expect(css).not.toContain("pv-maestro-lista");
});

it("la marca de pendiente del lateral va dentro de su fila, no cinco píxeles por debajo", () => {
  const css = leer("./_ui/lateral.css");
  expect(css).toMatch(/\.rl \.tab-pendiente \{[^}]*bottom:\s*[0-9]/);
  // En filas abiertas cubre la columna del texto; en Crear no se pinta (sería del mismo color que el botón).
  expect(css).toMatch(/\.rl \.tab-pendiente \{[^}]*left:\s*10px/);
  expect(css).toMatch(/\.rl-crear \.tab-pendiente \{[^}]*display:\s*none/);
  expect(css).toMatch(/html\[data-barra="contraida"\] \.lg \.rl \.tab-pendiente \{[^}]*width:\s*22px/);
});

it("sin barra-listo no hay transición al primer pintado del lateral, halo incluido", () => {
  const css = leer("./_ui/lateral.css");
  expect(css).toContain("html:not(.barra-listo)");
  const bloque = css.match(/html:not\(\.barra-listo\)[^{]*\{[^}]*transition:\s*none/);
  expect(bloque?.[0]).toContain(".halo-ambiental");
  expect(bloque?.[0]).toContain(".cr-halo");
});

it("usa el corte de escritorio en 1024 px en la base, Liga, Ficha y páginas públicas", () => {
  for (const hoja of ["./liga.css", "./_ui/acceso-v3.css", "./_ui/paginas.css", "./liga/ranking.css", "./ficha/[id]/ficha.css"]) {
    const css = leer(hoja);
    expect(css).not.toMatch(/880px|879px/);
    expect(css).toContain("min-width: 1024px");
  }
});
