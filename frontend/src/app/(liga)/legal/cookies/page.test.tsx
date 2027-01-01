import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (clave: string, vars?: Record<string, string>) =>
    vars ? `${clave} ${JSON.stringify(vars)}` : clave,
  getLocale: async () => "es",
}));
vi.mock("../PlantillaLegal", () => ({
  PlantillaLegal: ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
    <main><h1>{titulo}</h1>{children}</main>
  ),
}));
vi.mock("@/lib/sitio", () => ({ metadataCompartir: (x: unknown) => x }));
vi.mock("@/components/Enlace", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import Pagina from "./page";
import es from "@vennett/textos/messages/es/legal.json";
import en from "@vennett/textos/messages/en/legal.json";
import inventario from "@vennett/textos/inventario-cookies.json";

// Toda clave de cookie, localStorage o sessionStorage que escribe frontend/src.
// Si el código añade una clave nueva, este test falla hasta añadir su fila en page.tsx y aquí.
const INVENTARIO: [string, string, string][] = [
  ["liguilla-sesion", "legal_cookies_session_purpose", "legal_cookies_session_duration"],
  ["vennett_locale", "legal_cookies_locale_purpose", "legal_cookies_locale_duration"],
  ["vennett_visitor_locale", "legal_cookies_visitor_purpose", "legal_cookies_locale_duration"],
  ["pwa_install_seen", "legal_cookies_pwa_purpose", "legal_cookies_local_duration"],
  ["vennett.alphagentic.ibkrEnHoy", "legal_cookies_ibkr_purpose", "legal_cookies_local_duration"],
  ["vennett-guia-crear-v2", "legal_cookies_guia_purpose", "legal_cookies_local_duration"],
  ["liga-barra", "legal_cookies_barra_purpose", "legal_cookies_local_duration"],
  ["liga-zona:{alias}", "legal_cookies_zona_purpose", "legal_cookies_local_duration"],
  ["vennett.avisos.preguntado", "legal_cookies_avisos_preguntado_purpose", "legal_cookies_local_duration"],
  ["vennett.avisos.pospuesto", "legal_cookies_avisos_pospuesto_purpose", "legal_cookies_local_duration"],
  ["criptico:v1:{idioma}:{numero}", "legal_cookies_criptico_partida_purpose", "legal_cookies_local_duration"],
  ["criptico:bienvenida", "legal_cookies_criptico_bienvenida_purpose", "legal_cookies_local_duration"],
  ["liga.origen.pila", "legal_cookies_origen_pila_purpose", "legal_cookies_browser_session_duration"],
  ["liga.volver", "legal_cookies_volver_purpose", "legal_cookies_browser_session_duration"],
  ["vennett.idea-portada", "legal_cookies_idea_purpose", "legal_cookies_idea_duration"],
  ["vennett.portada-resultado", "legal_cookies_portada_resultado_purpose", "legal_cookies_browser_session_duration"],
  ["vennett.caliente:v1", "legal_cookies_caliente_purpose", "legal_cookies_caliente_duration"],
];

it("lista en la tabla toda clave del inventario, con propósito y duración en es y en", async () => {
  const html = renderToStaticMarkup(await Pagina());
  for (const [nombre, proposito, duracion] of INVENTARIO) {
    expect(html, nombre).toContain(nombre);
    expect(html, proposito).toContain(proposito);
    expect(html, duracion).toContain(duracion);
    expect(es[proposito as keyof typeof es], proposito).toBeTruthy();
    expect(en[proposito as keyof typeof en], proposito).toBeTruthy();
    expect(es[duracion as keyof typeof es], duracion).toBeTruthy();
    expect(en[duracion as keyof typeof en], duracion).toBeTruthy();
  }
  const idea = inventario.find((fila) => fila.nombre === "vennett.idea-portada");
  expect(idea?.tipo).toBe("legal_cookies_local_storage");
  for (const tipo of new Set(inventario.flatMap((fila) => fila.tipo ?? []))) {
    expect(es[tipo as keyof typeof es], tipo).toBeTruthy();
    expect(en[tipo as keyof typeof en], tipo).toBeTruthy();
  }
});
