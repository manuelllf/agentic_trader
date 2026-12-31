import Link from "@/components/Enlace";
import type { Locale } from "@/i18n/locale";
import { slugsDeCalculadora } from "@/lib/blog/enlaces";
import { articulosPorSlug } from "@/lib/blog/publico";
import type { ClaveCalculadora } from "../catalogo";
import type { TraductorCalc } from "./formato";

/** Los artículos del boletín que explican lo que calcula esta página. */
export async function ArticulosCalculadora({ clave, idioma, t }: { clave: ClaveCalculadora; idioma: Locale; t: TraductorCalc }) {
  const articulos = await articulosPorSlug(slugsDeCalculadora(clave), idioma);
  if (!articulos.length) return null;
  return (
    <section className="calc-relacionadas">
      <h2>{t("calc_articulos_titulo")}</h2>
      <div className="calc-grid-tarjetas">
        {articulos.map((a) => (
          <Link key={a.slug} prefetch={false} className="calc-tarjeta" href={`/blog/${a.slug}`}>
            <h3>{a.titulo}</h3>
            <p>{a.resumen}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
