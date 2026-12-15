import Link from "@/components/Enlace";

type Traducir = (clave: string) => string;

/** Migas de las páginas de estrategia: Estrategias / tipo de página. */
export function Migas({ t, actual }: { t: Traducir; actual: string }) {
  return (
    <nav className="migas" aria-label={t("estr_migas_aria")}>
      <Link href="/estrategias">{t("estr_cabecera")}</Link>
      <span aria-hidden="true">/</span>
      <span>{actual}</span>
    </nav>
  );
}
