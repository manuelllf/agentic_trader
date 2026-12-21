import { z } from "zod";
import { todasLasGuias } from "@/app/(liga)/aprender/guias";
import { leerCiclo, leerMercado } from "@/lib/aprender";
import { markdownGuia } from "@/lib/markdown/guias";
import { traductorMarkdown } from "@/lib/markdown/traductor";
import { idiomaSchema } from "../comun";
import { conAviso, urlPublica } from "../descargo";
import type { DefinicionHerramienta } from "../herramienta";

const esquema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9-]+$/).max(120).optional().describe("Guide slug: lowercase letters, digits and hyphens only, max 120 characters. Optional: omit it to list all guides."),
  lang: idiomaSchema,
});

export const guiaDelGlosario: DefinicionHerramienta<typeof esquema> = {
  nombre: "get_glossary_guide",
  titulo: "Vennett learning guides",
  descripcion:
    "Educational guides from Vennett (paper trading, P/E, drawdown, the 4 % rule, how to read a 10-Q, and more). Without slug it lists them; with slug it returns the guide as Markdown.",
  esquema,
  async ejecutar({ slug, lang }) {
    const t = await traductorMarkdown(lang);
    const guias = todasLasGuias();
    if (slug === undefined) {
      return {
        datos: conAviso(
          { guides: guias.map((g) => ({ slug: g.slug, title: t.t(`learn_${g.clave}_t`), minutes: g.minutos, url: urlPublica(`/aprender/${g.slug}`, lang) })) },
          lang,
          urlPublica("/aprender", lang),
        ),
      };
    }
    const guia = guias.find((g) => g.slug === slug);
    const url = urlPublica(`/aprender/${slug}`, lang);
    if (!guia) return { datos: conAviso({ found: false, slug }, lang, urlPublica("/aprender", lang)), error: true };
    const [ciclo, mercado] = await Promise.all([leerCiclo(), guia.clave === "g2" ? leerMercado() : Promise.resolve(null)]);
    const markdown = markdownGuia({ slug, idioma: lang, t, ciclo, mercado });
    return { datos: conAviso({ found: markdown !== null, slug, title: t.t(`learn_${guia.clave}_t`), markdown }, lang, url) };
  },
};
