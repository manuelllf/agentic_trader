import type { ReactNode } from "react";
import Link from "@/components/Enlace";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { migasJsonLd, JsonLd } from "@/lib/jsonLd";
import { URL_PUBLICA, metadataCompartir } from "@/lib/sitio";
import { PANTALLAS, claveTexto, pantallaPorSlug, pantallaPorSlugEs, type PantallaCatalogo } from "../catalogo";
import { leerDetallePantalla } from "../datos";
import {
  etiquetaSector, formatearDelta, formatearFecha, formatearMesAnio, formatearMetrica, formatearNumero,
  type Traductor,
} from "../_ui/formato";
import { IconoFamilia } from "../_ui/Icono";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return PANTALLAS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const p = pantallaPorSlug(slug);
  if (!p) notFound();
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCompartir({
    titulo: t(claveTexto(p.id, "titulo")),
    descripcion: t(claveTexto(p.id, "descripcion")),
    idioma,
    ruta: `/screener/${p.slug}`,
  });
}

function TarjetaPantalla({ p, t }: { p: PantallaCatalogo; t: Traductor }) {
  return (
    <Link className="calc-tarjeta" href={`/screener/${p.slug}`}>
      <div className="pant-tarjeta-cab">
        <IconoFamilia familia={p.familia} />
        <h3>{t(claveTexto(p.id, "titulo"))}</h3>
      </div>
      <p>{t(claveTexto(p.id, "descripcion"))}</p>
      <span className="calc-enlace-texto">{t("pantallas_ver_pantalla")}</span>
    </Link>
  );
}

export default async function DetallePantalla({ params }: Props) {
  const { slug } = await params;
  const p = pantallaPorSlug(slug);
  if (!p) notFound();
  const [tRaw, locale, detalle] = await Promise.all([
    getTranslations(), getLocale(), leerDetallePantalla(p.slug),
  ]);
  const t: Traductor = (clave, valores) => tRaw(clave, valores);
  const idioma = normalizeLocale(locale) ?? "es";
  const meta = detalle?.pantalla ?? null;
  const snapshot = detalle?.snapshot ?? null;
  const disponible = meta?.disponible ?? p.disponible;
  const titulo = t(claveTexto(p.id, "titulo"));
  const mesAnio = snapshot ? formatearMesAnio(snapshot.scan_fecha, idioma) : null;
  const fecha = snapshot ? formatearFecha(snapshot.scan_fecha, idioma) : null;
  const url = urlsDeIdiomas(URL_PUBLICA, `/screener/${p.slug}`)[idioma];
  const relacionadas = (meta?.relacionadas ?? p.relacionadas)
    .map((slugRel) => pantallaPorSlugEs(slugRel))
    .filter((x): x is PantallaCatalogo => Boolean(x));
  const regla = meta ? (idioma === "en" ? meta.regla_en : meta.regla_es) : null;
  const orden = meta ? (idioma === "en" ? meta.orden_en : meta.orden_es) : null;
  const motivo = meta ? (idioma === "en" ? meta.motivo_en : meta.motivo_es) : null;
  const h1 = mesAnio ? `${titulo}, ${t("pantalla_h1_escaneo", { mes: mesAnio })}` : titulo;
  const datos = [
    migasJsonLd(idioma, [
      { nombre: t("pantallas_indice_titulo"), ruta: "/screener" },
      { nombre: titulo, ruta: `/screener/${p.slug}` },
    ]),
    ...(snapshot ? [{
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: titulo,
      inLanguage: idioma,
      url,
      numberOfItems: snapshot.resumen.total_pasan,
      itemListElement: snapshot.filas.map((fila, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: `${fila.ticker} · ${fila.nombre ?? fila.ticker}`,
        item: {
          "@type": "Corporation",
          name: fila.nombre ?? fila.ticker,
          tickerSymbol: fila.ticker,
        },
      })),
    }] : []),
  ];

  const res = snapshot?.resumen ?? null;
  const fmt = (valor: number, decimales = 0) => formatearNumero(valor, idioma, decimales);
  const celdasResumen: ReactNode[] = [];
  if (res) {
    celdasResumen.push(
      <div key="empresas">
        <b className="cifra">{fmt(res.total_pasan)}</b>
        <span>{t("pantalla_resumen_empresas_label", { total: fmt(res.total_puntuadas) })}</span>
      </div>,
    );
    if (res.per_mediana !== null) {
      celdasResumen.push(
        <div key="per">
          <b className="cifra">{t("pantalla_metrica_per", { valor: fmt(res.per_mediana, 1) })}</b>
          <span>
            {res.per_mercado_mediana !== null
              ? t("pantalla_resumen_per_label", { mercado: fmt(res.per_mercado_mediana, 1) })
              : t("pantalla_resumen_per_label_sin_mercado")}
          </span>
        </div>,
      );
    }
    if (res.con_anterior) {
      celdasResumen.push(
        <div key="movimiento">
          <b className="cifra">
            {t("pantalla_resumen_mov_valor", {
              dentro: fmt(res.total_entradas), fuera: fmt(res.total_salidas),
            })}
          </b>
          <span>{t("pantalla_resumen_mov_label")}</span>
        </div>,
      );
    } else if (res.posiciones_filas !== null && res.posiciones_filas !== undefined) {
      celdasResumen.push(
        <div key="posiciones">
          <span>
            {t("pantalla_resumen_posiciones", {
              filas: fmt(res.posiciones_filas),
              empresas: fmt(res.posiciones_empresas ?? 0),
              inscripciones: fmt(res.posiciones_inscripciones ?? 0),
            })}
          </span>
        </div>,
      );
    }
  }

  return (
    <div className="bloque-pub pant-pagina">
      <main className="calc-pagina">
        <div className="calc-contenedor sg-datos">
          <JsonLd datos={datos} />
          <h1>{h1}</h1>

          {!detalle && <p className="calc-bajada">{t("pantalla_sin_conexion")}</p>}

          {detalle && !disponible && (
            <>
              <p className="calc-bajada">{t("pantalla_no_disponible")}</p>
              <div className="pant-caja">
                <h2>{t("pantalla_no_disponible_titulo")}</h2>
                {motivo && <p className="pant-txt">{motivo}</p>}
              </div>
            </>
          )}

          {detalle && disponible && !snapshot && (
            <div className="pant-caja">
              <p className="pant-txt">{t("pantalla_sin_snapshot")}</p>
            </div>
          )}

          {snapshot && res && (
            <>
              <p className="calc-aviso-datos">
                {t("pantalla_detalle_aviso", { fecha: fecha ?? "", n: fmt(snapshot.filas.length) })}
              </p>
              <section className="banda" aria-label={titulo}>
                <div className="banda-grid" data-celdas={celdasResumen.length}>
                  {celdasResumen}
                </div>
              </section>

              <h2 className="pant-sec">
                {t("pantalla_tabla_titulo", { n: fmt(snapshot.filas.length) })}
              </h2>
              <ul className="filas-casa">
                {snapshot.filas.map((fila) => {
                  const estado = fila.nueva === true ? t("pantalla_nueva")
                    : fila.nueva === false ? t("pantalla_se_mantiene") : null;
                  const deltaTxt = fila.delta !== null ? formatearDelta(fila.delta, idioma) : null;
                  const linea = [etiquetaSector(fila.sector, t), estado, deltaTxt].filter(Boolean).join(" · ");
                  const notaTxt = deltaTxt
                    ? t("pantalla_nota_con_delta", { nota: fmt(fila.nota, 1), delta: deltaTxt })
                    : t("pantalla_nota_valor", { nota: fmt(fila.nota, 1) });
                  return (
                    <li key={fila.ticker} className="fila-casa">
                      <span className="tile" aria-hidden="true">
                        {fila.ticker.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="fc-texto">
                        <b>{fila.ticker} {fila.nombre ?? fila.ticker}</b>
                        <small>{linea}</small>
                      </span>
                      <span className="fc-cifras">
                        <b className="cifra">{formatearMetrica(p.id, fila, idioma, t)}</b>
                        <small>{notaTxt}</small>
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="calc-nota">{t("pantalla_nota_tabla")}</p>

              {res.con_anterior ? (
                <>
                  <h2 className="pant-sec">{t("pantalla_entraron")}</h2>
                  {snapshot.entradas.length > 0 ? (
                    <ul className="cinco">
                      {snapshot.entradas.map((fila) => (
                        <li key={fila.ticker}>
                          <span>
                            {t("pantalla_mov_fila", {
                              ticker: fila.ticker, nombre: fila.nombre ?? fila.ticker,
                              sector: etiquetaSector(fila.sector, t),
                            })}
                          </span>
                          <b className="cifra">
                            {fila.per !== null
                              ? t("pantalla_metrica_per", { valor: fmt(fila.per, 1) })
                              : t("pantalla_sin_dato")}
                          </b>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="calc-nota">{t("pantalla_sin_movimientos")}</p>}
                  <h2 className="pant-sec">{t("pantalla_salieron")}</h2>
                  {snapshot.salidas.length > 0 ? (
                    <ul className="cinco">
                      {snapshot.salidas.map((fila) => (
                        <li key={fila.ticker}>
                          <span>
                            {t("pantalla_mov_fila", {
                              ticker: fila.ticker, nombre: fila.nombre ?? fila.ticker,
                              sector: etiquetaSector(fila.sector, t),
                            })}
                          </span>
                          <b className="cifra">
                            {fila.per !== null
                              ? t("pantalla_metrica_per", { valor: fmt(fila.per, 1) })
                              : t("pantalla_sin_dato")}
                          </b>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="calc-nota">{t("pantalla_sin_movimientos")}</p>}
                </>
              ) : (
                <p className="calc-nota">{t("pantalla_primer_snapshot")}</p>
              )}
            </>
          )}

          {detalle && meta && regla && orden && (
            <section className="pant-caja pant-reglas">
              <h2>{t("pantalla_reglas_titulo")}</h2>
              <p className="pant-txt"><b>{t("pantalla_regla_criterio")}</b> {regla}</p>
              <p className="pant-txt"><b>{t("pantalla_regla_orden")}</b> {orden}</p>
              <p className="pant-txt">
                {fecha
                  ? t("pantalla_regla_fuente", { fecha })
                  : t("pantalla_regla_fuente_sin_fecha")}
              </p>
              <p className="pant-txt">{t("pantalla_regla_acceso")}</p>
              <p className="pant-txt">{t("pantalla_regla_aviso")}</p>
            </section>
          )}

          <p className="pant-pie">{t("pantalla_pie_aviso")}</p>

          <section className="calc-relacionadas">
            <h2>{t("pantalla_relacionadas_titulo")}</h2>
            <div className="calc-grid-tarjetas">
              {relacionadas.map((rel) => <TarjetaPantalla key={rel.slug} p={rel} t={t} />)}
            </div>
          </section>

          <div className="pant-acciones">
            <Link className="btn pri" href="/registrar?next=/crear">{t("pantalla_cta_estrategia")}</Link>
            <Link className="btn" href="/screener">{t("pantalla_todas")}</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
