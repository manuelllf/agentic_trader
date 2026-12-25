import Link from "@/components/Enlace";
import type { Locale } from "@/i18n/locale";
import { hrefCrear } from "../_ui/enlacesPublicos";

type Traducir = (clave: string) => string;

/** Cierre de las páginas de estrategia: crear la propia, ver la clasificación o volver a todas. */
export function SiguientePaso({ t, idioma }: { t: Traducir; idioma: Locale }) {
  return (
    <section className="siguiente-paso" aria-labelledby="sig-t">
      <h2 id="sig-t">{t("estr_sig_titulo")}</h2>
      <div className="acciones">
        <Link className="btn pri" href={hrefCrear(idioma)}>{t("estr_sig_crear")}</Link>
        <Link className="btn" href="/liga">{t("estr_sig_clasificacion")}</Link>
        <Link className="btn" href="/estrategias">{t("estr_sig_todas")}</Link>
      </div>
    </section>
  );
}
