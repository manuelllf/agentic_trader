"use client";

// Filtros del índice de pantallas: familia y texto, sin recargar la página.
import { useState } from "react";
import { useTranslations } from "next-intl";
import { FAMILIAS, type FamiliaPantalla } from "../catalogo";
import { DirectorioFila, type ItemDirectorio } from "./DirectorioFila";

const BUSCAR_SVG = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);

type FiltroFamilia = "todas" | FamiliaPantalla;

export function IndiceCliente({ items }: { items: ItemDirectorio[] }) {
  const t = useTranslations();
  const [fam, setFam] = useState<FiltroFamilia>("todas");
  const [q, setQ] = useState("");
  const consulta = q.trim().toLowerCase();
  const conteo = (clave: FiltroFamilia) =>
    clave === "todas" ? items.length : items.filter((x) => x.familia === clave).length;
  const pestanas: { clave: FiltroFamilia; etiqueta: string }[] = [
    { clave: "todas", etiqueta: t("pantalla_tab_todas") },
    { clave: "sector", etiqueta: t("pantalla_tab_sector") },
    { clave: "combinada", etiqueta: t("pantalla_tab_combinadas") },
    { clave: "ranking", etiqueta: t("pantalla_tab_ranking") },
  ];

  let totalMostradas = 0;
  const secciones = FAMILIAS.map((familia) => {
    if (fam !== "todas" && fam !== familia.clave) return null;
    const visibles = items.filter((item) =>
      item.familia === familia.clave
      && (!consulta || item.buscar.toLowerCase().includes(consulta)));
    if (!visibles.length) return null;
    totalMostradas += visibles.length;
    return (
      <section key={familia.clave} className="sg-fam" aria-labelledby={`fam-${familia.clave}`}>
        <div className="sg-fam-hd">
          <h2 className="sg-h2" id={`fam-${familia.clave}`}>{t(`pantalla_familia_${familia.clave}`)}</h2>
          <p className="sg-sub">{t(`pantalla_familia_${familia.clave}_sub`)}</p>
        </div>
        <div className="sg-sheet">
          <div className="sg-dir-hd" aria-hidden="true">
            {familia.sufijosHd.map((sufijo, idx) => (
              <span key={sufijo} className={idx > 0 && idx < 3 ? "sg-r" : undefined}>
                {t(`pantalla_hd_${familia.clave}_${sufijo}`)}
              </span>
            ))}
          </div>
          <ul className="sg-dir-list">
            {visibles.map((item) => <DirectorioFila key={item.slug} item={item} />)}
          </ul>
        </div>
      </section>
    );
  });

  return (
    <>
      <div className="sg-controls">
        <div className="sg-tabs" role="group" aria-label={t("pantalla_filtrar_familia_aria")}>
          {pestanas.map((p) => (
            <button key={p.clave} type="button" className="sg-tab"
              aria-pressed={fam === p.clave}
              onClick={() => setFam(p.clave)}>
              {p.etiqueta}<small>({conteo(p.clave)})</small>
            </button>
          ))}
        </div>
        <label className="sg-search">
          {BUSCAR_SVG}
          <span className="sr-only">{t("pantalla_buscar_label")}</span>
          <input type="search" value={q} placeholder={t("pantalla_buscar_placeholder")}
            onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {totalMostradas > 0 ? secciones : (
        <div className="sg-vacio">
          <h2 className="sg-h2">{t("pantalla_busqueda_vacia_titulo")}</h2>
          <p>{t("pantalla_busqueda_vacia_texto")}</p>
          <button type="button" className="btn pri"
            onClick={() => { setFam("todas"); setQ(""); }}>
            {t("pantalla_busqueda_vacia_accion", { n: items.length })}
          </button>
        </div>
      )}
    </>
  );
}
