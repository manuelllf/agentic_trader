import Link from "@/components/Enlace";

type Traducir = (clave: string) => string;

/** Cierre de las páginas de estrategia: ver cómo va en la clasificación o volver a todas. */
export function SiguientePaso({ t }: { t: Traducir }) {
  return (
    <section className="siguiente-paso" aria-labelledby="sig-t">
      <span className="ceja">{t("estr_sig_ceja")}</span>
      <h2 id="sig-t">{t("estr_sig_titulo")}</h2>
      <div className="acciones">
        <Link className="btn pri" href="/liga">{t("estr_sig_clasificacion")}</Link>
        <Link className="btn" href="/estrategias">{t("estr_sig_todas")}</Link>
      </div>
    </section>
  );
}
