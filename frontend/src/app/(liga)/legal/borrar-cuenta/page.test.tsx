import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (clave: string, vars?: Record<string, string>) =>
    vars ? `${clave} ${JSON.stringify(vars)}` : clave,
}));
vi.mock("../PlantillaLegal", () => ({
  PlantillaLegal: ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
    <main><h1>{titulo}</h1>{children}</main>
  ),
}));
vi.mock("@/lib/sitio", () => ({ metadataCompartir: (x: unknown) => x }));

import Pagina from "./page";

it("muestra los pasos, la vía por correo y lo que se conserva", async () => {
  const html = renderToStaticMarkup(await Pagina());
  expect(html).toContain("<h1>legal_delete_title</h1>");
  expect(html).toContain("legal_delete_step_3");
  expect(html).toContain("account_palabra_baja");
  expect(html).toContain("legal_delete_no_access_text");
  expect(html).toContain("legal_privacy_retention_backups");
});
