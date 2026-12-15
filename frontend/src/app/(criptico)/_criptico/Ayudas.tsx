import type { Acertijo, Ayuda, Traducir } from "@/lib/criptico/tipos";

export default function Ayudas({ acertijo, usadas, pedir, verSolucion, ocupado, t, mostrarSolucion = true }: {
  acertijo: Acertijo; usadas: Ayuda[]; pedir: (tipo: Ayuda) => void;
  verSolucion: () => void; ocupado: boolean; t: Traducir; mostrarSolucion?: boolean;
}) {
  return <section className="cr-bloque cr-bloque-ayudas" aria-label={t("cr_ayudas")}>
    <div className="cr-encabezado"><h2>{t("cr_pistas")}</h2>
    </div>
    <div className="cr-ayudas">{(["def", "ind", "mat", "letra"] as Ayuda[]).map(tipo =>
      <button type="button" key={tipo} aria-label={t(`cr_${tipo}`)} aria-pressed={usadas.includes(tipo)} disabled={ocupado || usadas.includes(tipo)}
        onClick={() => pedir(tipo)}>{t(`cr_${tipo}`)}<span className="cr-pedir">{t(usadas.includes(tipo) ? "cr_usada" : "cr_pedir")}</span></button>)}</div>
    {usadas.length > 0 && <ul className="cr-explicaciones">{usadas.map(tipo => <li key={tipo}>
      <b>{t(`cr_${tipo}`)}. </b>{tipo === "letra" ? t("cr_letra_texto") : acertijo.ayudas[tipo]}
    </li>)}</ul>}
    {mostrarSolucion && <button type="button" className="cr-enlace cr-suave" disabled={ocupado} onClick={verSolucion}>{t("cr_solucion")}</button>}
  </section>;
}
