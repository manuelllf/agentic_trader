import type { ReactNode } from "react";
import Link from "@/components/Enlace";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { normalizeLocale, type Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { migasJsonLd, JsonLd } from "@/lib/jsonLd";
import { URL_PUBLICA, metadataCompartir, tituloSeo } from "@/lib/sitio";
import {
  PANTALLAS, claveCorto, claveMetaTitulo, claveTexto, pantallaPorSlug, pantallaPorSlugEs, type PantallaCatalogo,
} from "../catalogo";
import { slugsDePantalla } from "@/lib/blog/enlaces";
import { articulosPorSlug } from "@/lib/blog/publico";
import { leerDetallePantalla, leerIndicePantallas, type FilaPantalla, type ResumenPantalla } from "../datos";
import {
  etiquetaSector, formatearDelta, formatearFecha, formatearMesAnio, formatearNumero, formatearPerTxt, metricaNumero,
  nombreVisible, perVisible, type Traductor,
} from "../_ui/formato";
import { DirectorioFila, type ItemDirectorio } from "../_ui/DirectorioFila";
import { TablaPantalla } from "../_ui/TablaPantalla";

type Props = { params: Promise<{ slug: string }> };
type TraductorServer = Awaited<ReturnType<typeof getTranslations>>;

export function generateStaticParams() {
  return PANTALLAS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const p = pantallaPorSlug(slug);
  if (!p) notFound();
  const [t, idioma, detalle] = await Promise.all([
    getTranslations(), getLocale(), leerDetallePantalla(p.slug),
  ]);
  const loc = normalizeLocale(idioma) ?? "es";
  const iso = detalle?.snapshot?.scan_fecha ?? null;
  const mesAnio = iso ? formatearMesAnio(iso, loc) : null;
  return metadataCompartir({
    titulo: tituloSeo(t(claveMetaTitulo(p.id), { mes: loc === "en" && mesAnio ? `, ${mesAnio}` : "" })),
    descripcion: t(claveTexto(p.id, "descripcion"), { fecha: mesAnio ? ` (${mesAnio})` : "" }),
    idioma,
    ruta: `/screener/${p.slug}`,
  });
}

function nombreDe(f: FilaPantalla): string {
  return nombreVisible(f.ticker, f.nombre) ?? f.ticker;
}

function kpisDe(
  p: PantallaCatalogo, res: ResumenPantalla, filas: FilaPantalla[], idioma: Locale, t: Traductor,
): { valor: string; etiqueta: string }[] {
  const sinDato = t("pantalla_sin_dato");
  const f0 = (v: number) => formatearNumero(v, idioma, 0);
  const per = (v: number | null) => formatearPerTxt(v, idioma, 1) ?? sinDato;
  const delta = (v: number | null) => (v !== null ? formatearDelta(v, idioma) : sinDato);
  const pasanDe: { valor: string; etiqueta: string } = {
    valor: f0(res.total_pasan), etiqueta: t("pantalla_kpi_pasan_de", { total: f0(res.total_puntuadas) }),
  };
  if (p.familia === "sector") {
    return [
      pasanDe,
      { valor: per(res.per_grupo_mediana), etiqueta: t("pantalla_kpi_med_grupo") },
      { valor: per(res.per_mediana), etiqueta: t("pantalla_kpi_med_pasan", { pasan: f0(res.total_pasan) }) },
    ];
  }
  if (p.id === "per_bajo") {
    return [
      { valor: f0(res.total_pasan), etiqueta: t("pantalla_kpi_pasan_per") },
      { valor: per(res.per_mediana), etiqueta: t("pantalla_kpi_per_conjunto") },
      { valor: per(res.per_mercado_mediana), etiqueta: t("pantalla_kpi_per_mercado") },
    ];
  }
  if (p.familia === "combinada") {
    const tercero = res.con_anterior
      ? { valor: `+${f0(res.total_entradas)} / −${f0(res.total_salidas)}`, etiqueta: t("pantalla_kpi_entran_salen") }
      : { valor: per(res.per_mercado_mediana), etiqueta: t("pantalla_kpi_per_mercado") };
    return [pasanDe, { valor: per(res.per_mediana), etiqueta: t("pantalla_kpi_per_conjunto") }, tercero];
  }
  if (p.id === "top500" || p.id === "low500") {
    const f1era = filas[0];
    return [
      { valor: f0(res.total_pasan), etiqueta: t("pantalla_kpi_componentes") },
      { valor: f1era ? formatearNumero(f1era.nota, idioma, 1) : sinDato, etiqueta: t(p.id === "top500" ? "pantalla_kpi_nota_alta" : "pantalla_kpi_nota_baja") },
      { valor: per(res.per_mediana), etiqueta: t("pantalla_kpi_per_sp500") },
    ];
  }
  if (p.id === "subidas" || p.id === "bajadas") {
    const up = p.id === "subidas";
    return [
      { valor: f0(res.total_pasan), etiqueta: t(up ? "pantalla_kpi_subieron" : "pantalla_kpi_bajaron") },
      { valor: delta(filas[0]?.delta ?? null), etiqueta: t(up ? "pantalla_kpi_mayor_subida" : "pantalla_kpi_mayor_bajada") },
      { valor: delta(res.cambio_mediano), etiqueta: t("pantalla_kpi_cambio_med") },
    ];
  }
  const ins = res.posiciones_inscripciones;
  const est = filas[0]
    ? (metricaNumero(filas[0].metricas, "estrategias") ?? metricaNumero(filas[0].metricas, "veces"))
    : null;
  return [
    { valor: f0(res.total_pasan), etiqueta: t("pantalla_kpi_en_cartera") },
    { valor: ins !== null && ins !== undefined ? f0(ins) : sinDato, etiqueta: t("pantalla_kpi_estrategias_activas") },
    {
      valor: est !== null && ins !== null && ins !== undefined
        ? t("pantalla_dir_entre", { a: f0(est), b: f0(ins) }) : sinDato,
      etiqueta: t("pantalla_dir_max_coincidencia"),
    },
  ];
}

function metaDe(
  p: PantallaCatalogo, res: ResumenPantalla, fechaTxt: string, idioma: Locale, t: Traductor,
): string {
  const med = res.per_grupo_mediana != null
    ? formatearNumero(res.per_grupo_mediana, idioma, 1) : t("pantalla_sin_dato");
  if (p.familia === "sector") return t("pantalla_meta_sector", { fecha: fechaTxt, med });
  if (p.id === "top500" || p.id === "low500") return t("pantalla_meta_sp500", { fecha: fechaTxt });
  if (p.id === "subidas" || p.id === "bajadas") return t("pantalla_meta_movimiento", { fecha: fechaTxt });
  if (p.id === "mas_usadas") return t("pantalla_meta_mas_usadas");
  return t("pantalla_meta_line", { fecha: fechaTxt });
}

// Respuesta directa de la lista: una frase con las cifras que la tabla despliega debajo.
function respuestaDe(
  p: PantallaCatalogo, res: ResumenPantalla, filas: FilaPantalla[], idioma: Locale,
  traw: TraductorServer, t: Traductor,
): ReactNode {
  const b = (chunks: ReactNode) => <b>{chunks}</b>;
  const sinDato = t("pantalla_sin_dato");
  const f0 = (v: number) => formatearNumero(v, idioma, 0);
  const f1 = (v: number) => formatearNumero(v, idioma, 1);
  if (!filas.length) return t("pantalla_resp_sin_filas");
  const f0era = filas[0];
  if (p.familia === "sector") {
    const med = res.per_grupo_mediana != null ? f1(res.per_grupo_mediana) : sinDato;
    const base = traw.rich("pantalla_resp_sector_a", {
      pasan: f0(res.total_pasan), grupo: t(`pantalla_grupo_${p.id}`), med, b,
    });
    const mostradas = filas.length < res.total_pasan
      ? traw.rich("pantalla_resp_mas_baratas", { n: f0(filas.length) })
      : traw.rich("pantalla_resp_disponibles", { n: f0(filas.length) });
    const per = perVisible(f0era.per);
    const encabeza = per !== null
      ? traw.rich("pantalla_resp_encabeza", { nombre: nombreDe(f0era), per: f1(per), b }) : null;
    return <>{base}{mostradas}{encabeza}</>;
  }
  if (p.id === "per_bajo") {
    const perd = filas.filter((f) => {
      const ben = metricaNumero(f.metricas, "beneficio_neto");
      return ben !== null && ben < 0;
    }).length;
    const maxPer = Math.max(...filas.map((f) => perVisible(f.per) ?? 0));
    const valores = {
      pasan: f0(res.total_pasan),
      total: f0(res.total_puntuadas),
      med: res.per_mediana !== null ? f1(res.per_mediana) : sinDato,
      n: f0(filas.length),
      max: f1(maxPer),
      perd: f0(perd),
      b,
    };
    return traw.rich(perd > 0 ? "pantalla_resp_per_bajo" : "pantalla_resp_per_bajo_cero", valores);
  }
  if (p.familia === "combinada") {
    return traw.rich("pantalla_resp_combinada", {
      pasan: f0(res.total_pasan),
      total: f0(res.total_puntuadas),
      regla: t(`pantalla_resp_regla_${p.id}`),
      n: f0(filas.length),
      orden: t(p.id === "crecimiento" ? "pantalla_resp_orden_fund" : "pantalla_resp_orden_nota"),
      b,
    });
  }
  if (p.id === "top500" || p.id === "low500") {
    const per = perVisible(f0era.per);
    const base = traw.rich(p.id === "top500" ? "pantalla_resp_sp500_top" : "pantalla_resp_sp500_baja", {
      shown: f0(filas.length), n: f0(res.total_pasan), nombre: nombreDe(f0era), nota: f1(f0era.nota), b,
    });
    const extra = per !== null ? traw.rich("pantalla_resp_sp500_per", { per: f1(per), b }) : null;
    return <>{base}{extra}{"."}</>;
  }
  if (p.id === "subidas" || p.id === "bajadas") {
    const up = p.id === "subidas";
    return traw.rich(up ? "pantalla_resp_subidas" : "pantalla_resp_bajadas", {
      pasan: f0(res.total_pasan),
      cm: res.cambio_mediano !== null ? formatearDelta(res.cambio_mediano, idioma) : sinDato,
      n: f0(filas.length),
      nombre: nombreDe(f0era),
      delta: f0era.delta !== null ? formatearDelta(f0era.delta, idioma) : sinDato,
      b,
    });
  }
  const ins = res.posiciones_inscripciones;
  const base = traw.rich("pantalla_resp_mas_usadas", {
    pasan: f0(res.total_pasan), ins: ins !== null && ins !== undefined ? f0(ins) : sinDato, b,
  });
  const est = (f: FilaPantalla) => metricaNumero(f.metricas, "estrategias")
    ?? metricaNumero(f.metricas, "veces");
  const e1 = est(f0era);
  const segunda = filas[1];
  const e2 = segunda ? est(segunda) : null;
  if (e1 !== null && segunda && e2 === e1) {
    return <>{base}{traw.rich(e1 === 1 ? "pantalla_resp_mas_top2_una" : "pantalla_resp_mas_top2", {
      a: nombreDe(f0era), nom2: nombreDe(segunda), e: f0(e1), b,
    })}</>;
  }
  if (e1 !== null) {
    return <>{base}{traw.rich(e1 === 1 ? "pantalla_resp_mas_top1_una" : "pantalla_resp_mas_top1", {
      a: nombreDe(f0era), e: f0(e1), b,
    })}</>;
  }
  return base;
}

export default async function DetallePantalla({ params }: Props) {
  const { slug } = await params;
  const p = pantallaPorSlug(slug);
  if (!p) notFound();
  const [tRaw, locale, detalle, indice] = await Promise.all([
    getTranslations(), getLocale(), leerDetallePantalla(p.slug), leerIndicePantallas().catch(() => null),
  ]);
  if (!detalle) notFound();
  const t: Traductor = (clave, valores) => tRaw(clave, valores);
  const idioma = normalizeLocale(locale) ?? "es";
  const articulos = await articulosPorSlug(slugsDePantalla(p.id), idioma);
  const meta = detalle?.pantalla ?? null;
  const snapshot = detalle?.snapshot ?? null;
  const disponible = meta?.disponible ?? p.disponible;
  const titulo = t(claveTexto(p.id, "titulo"));
  const fechaTxt = snapshot ? formatearFecha(snapshot.scan_fecha, idioma) : null;
  const url = urlsDeIdiomas(URL_PUBLICA, `/screener/${p.slug}`)[idioma];
  const sinMovimiento = p.familia === "ranking";
  const relacionadas = (meta?.relacionadas ?? p.relacionadas)
    .map((slugRel) => pantallaPorSlugEs(slugRel))
    .filter((x): x is PantallaCatalogo => Boolean(x));
  const regla = meta ? (idioma === "en" ? meta.regla_en : meta.regla_es) : null;
  const orden = meta ? (idioma === "en" ? meta.orden_en : meta.orden_es) : null;
  const motivo = meta ? (idioma === "en" ? meta.motivo_en : meta.motivo_es) : null;
  const res = snapshot?.resumen ?? null;

  const itemDe = (rel: PantallaCatalogo): ItemDirectorio => {
    const api = indice?.pantallas.find((x) => x.clave === rel.slug);
    return {
      id: rel.id,
      slug: rel.slug,
      familia: rel.familia,
      disponible: api?.disponible ?? rel.disponible,
      resumen: api?.resumen ?? null,
      primera: api?.primera_fila ?? null,
      segunda: api?.segunda_fila ?? null,
      buscar: "",
    };
  };

  const datos = [
    migasJsonLd(idioma, [
      { nombre: t("pantallas_indice_titulo"), ruta: "/screener" },
      { nombre: titulo, ruta: `/screener/${p.slug}` },
    ]),
    ...(snapshot ? [{
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: titulo,
      description: t(claveTexto(p.id, "descripcion"), { fecha: ` (${formatearMesAnio(snapshot.scan_fecha, idioma)})` }),
      inLanguage: idioma,
      url,
      dateModified: snapshot.scan_at || snapshot.scan_fecha,
      numberOfItems: snapshot.resumen.total_pasan,
      itemListElement: snapshot.filas.map((fila, idx) => {
        const nombre = nombreVisible(fila.ticker, fila.nombre);
        return {
          "@type": "ListItem",
          position: idx + 1,
          name: nombre ? `${fila.ticker} ${nombre}` : fila.ticker,
          item: {
            "@type": "Corporation",
            name: nombre ?? fila.ticker,
            tickerSymbol: fila.ticker,
          },
        };
      }),
    }, {
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: titulo,
      description: t(claveTexto(p.id, "descripcion"), { fecha: ` (${formatearMesAnio(snapshot.scan_fecha, idioma)})` }),
      url,
      inLanguage: idioma,
      creator: { "@type": "Organization", name: "Vennett", url: URL_PUBLICA },
      dateModified: snapshot.scan_at || snapshot.scan_fecha,
      temporalCoverage: snapshot.scan_fecha,
    }] : []),
  ];

  const fmt = (valor: number, decimales = 0) => formatearNumero(valor, idioma, decimales);
  const bTag = (chunks: ReactNode) => <b>{chunks}</b>;

  const listaMov = (items: FilaPantalla[], total: number): ReactNode => {
    if (!items.length) return <p className="sg-mov-nota">{t("pantalla_mov_sin_grupo")}</p>;
    return (<>
      <ul className="sg-mov-list">
        {items.map((fila) => {
          const nombre = nombreVisible(fila.ticker, fila.nombre);
          const per = perVisible(fila.per);
          return (
            <li key={fila.ticker}>
              <span>
                <b>{fila.ticker}</b>{nombre ? ` ${nombre}` : ""}
                <small>{etiquetaSector(fila.sector, t)}</small>
              </span>
              <b>{per !== null
                ? t("pantalla_dir_per_solo", { per: formatearPerTxt(per, idioma, 1) ?? "" })
                : `${t("pantalla_col_nota")} ${fmt(fila.nota, 1)}`}</b>
            </li>
          );
        })}
      </ul>
      {total > items.length && (
        <p className="sg-mov-nota">
          {t("pantalla_mov_corte", { n: fmt(items.length), total: fmt(total) })}
        </p>
      )}
    </>);
  };

  const detalleMov = (items: FilaPantalla[], total: number): string => {
    if (!total) return "";
    const nombres = items.slice(0, 3).map(nombreDe).join(", ");
    const mas = total > 3 ? t("pantalla_mov_y_mas") : "";
    return nombres ? ` (${nombres}${mas})` : "";
  };

  return (
    <div className="bloque-pub pant-pagina">
      <main className="calc-pagina sg-main">
        <div className="sg-wrap">
          <JsonLd datos={datos} />
          <nav className="calc-migas" aria-label={t("pantallas_migas_aria")}>
            <Link prefetch={false} href="/">{t("pantallas_migas_inicio")}</Link>
            <span aria-hidden="true">{"/"}</span>
            <Link prefetch={false} href="/screener">{t("pantallas_indice_titulo")}</Link>
            <span aria-hidden="true">{"/"}</span>
            <span>{t(claveCorto(p.id))}</span>
          </nav>
          <h1 className="sg-h1">{titulo}</h1>

          {!detalle && <p className="calc-bajada">{t("pantalla_sin_conexion")}</p>}

          {detalle && !disponible && (
            <>
              <p className="sg-lead">{t("pantalla_no_disponible")}</p>
              <section className="sg-panel" aria-labelledby="sg-pend-tit">
                <h2 className="sg-h2" id="sg-pend-tit">{t("pantalla_no_disponible_titulo")}</h2>
                {motivo && <p className="sg-mov-res">{motivo}</p>}
              </section>
            </>
          )}

          {snapshot && res && (
            <>
              <p className="sg-lead">
                {respuestaDe(p, res, snapshot.filas, idioma, tRaw, t)}
              </p>
              <p className="sg-meta-line">{metaDe(p, res, fechaTxt ?? "", idioma, t)}</p>
              <section className="sg-kpis" aria-label={titulo}>
                {kpisDe(p, res, snapshot.filas, idioma, t).map((kpi) => (
                  <div key={kpi.etiqueta} className="sg-kpi">
                    <b>{kpi.valor}</b><span>{kpi.etiqueta}</span>
                  </div>
                ))}
              </section>
              <TablaPantalla id={p.id} familia={p.familia} filas={snapshot.filas} resumen={res} />
            </>
          )}

          {detalle && meta && regla && orden && (
            <div className="sg-after">
              <section className="sg-panel" aria-labelledby="sg-reglas-tit">
                <h2 className="sg-h2" id="sg-reglas-tit">{t("pantalla_reglas_titulo")}</h2>
                <dl className="sg-reglas-dl">
                  <div>
                    <dt>{t("pantalla_regla_criterio_titulo")}</dt>
                    <dd>{regla}</dd>
                  </div>
                  <div>
                    <dt>{t("pantalla_regla_orden_titulo")}</dt>
                    <dd>{orden}</dd>
                  </div>
                  <div>
                    <dt>{t("pantalla_regla_fuente_titulo")}</dt>
                    <dd>
                      {fechaTxt
                        ? t("pantalla_regla_fuente_nueva", { fecha: fechaTxt })
                        : t("pantalla_regla_fuente_sin_fecha_nueva")}
                      {p.familia === "sector" && t("pantalla_regla_fuente_sector")}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("pantalla_regla_alcance_titulo")}</dt>
                    <dd>{t("pantalla_regla_acceso")}</dd>
                  </div>
                </dl>
              </section>
              <aside className="sg-cta-box" aria-label={t("pantalla_cta_titulo")}>
                <h2>{t("pantalla_cta_titulo")}</h2>
                <p>{t("pantalla_cta_texto")}</p>
                <Link prefetch={false} className="btn pri sg-cta-btn" href="/registrar?next=/crear">
                  {t("pantalla_cta_estrategia")}
                </Link>
              </aside>
            </div>
          )}

          {snapshot && res && !sinMovimiento && (
            !res.con_anterior ? (
              <section className="sg-panel sg-mov" aria-labelledby="sg-mov-tit">
                <h2 className="sg-h2" id="sg-mov-tit">{t("pantalla_mov_titulo")}</h2>
                <p className="sg-mov-res">{t("pantalla_primer_snapshot")}</p>
              </section>
            ) : (res.total_entradas + res.total_salidas > 0) && (
              <section className="sg-panel sg-mov" aria-labelledby="sg-mov-tit">
                <h2 className="sg-h2" id="sg-mov-tit">{t("pantalla_mov_titulo")}</h2>
                <p className="sg-mov-res">
                  {tRaw.rich("pantalla_mov_resumen", {
                    ent: fmt(res.total_entradas),
                    sal: fmt(res.total_salidas),
                    detalle: detalleMov(snapshot.entradas, res.total_entradas),
                    detalle2: detalleMov(snapshot.salidas, res.total_salidas),
                    b: bTag,
                  })}
                </p>
                <details className="sg-mov-det">
                  <summary>
                    {t("pantalla_mov_ver_detalle", {
                      ent: fmt(res.total_entradas),
                      entra: res.total_entradas === 1 ? t("pantalla_palabra_entra") : t("pantalla_palabra_entran"),
                      sal: fmt(res.total_salidas),
                      salen: res.total_salidas === 1 ? t("pantalla_palabra_sale") : t("pantalla_palabra_salen"),
                    })}
                  </summary>
                  <div className="sg-mov-grid">
                    <div className="sg-mov-col">
                      <h3>{t("pantalla_mov_entraron_n", { n: fmt(res.total_entradas) })}</h3>
                      {listaMov(snapshot.entradas, res.total_entradas)}
                    </div>
                    <div className="sg-mov-col">
                      <h3>{t("pantalla_mov_salieron_n", { n: fmt(res.total_salidas) })}</h3>
                      {listaMov(snapshot.salidas, res.total_salidas)}
                    </div>
                  </div>
                </details>
              </section>
            )
          )}

          <section className="sg-rel" aria-labelledby="sg-rel-tit">
            <h2 className="sg-h2" id="sg-rel-tit">{t("pantalla_relacionadas_titulo")}</h2>
            <div className="sg-sheet">
              <ul className="sg-dir-list">
                {relacionadas.map((rel) => (
                  <DirectorioFila key={rel.slug} item={itemDe(rel)} />
                ))}
              </ul>
            </div>
          </section>

          {articulos.length > 0 && (
            <section className="sg-rel" aria-labelledby="sg-art-tit">
              <h2 className="sg-h2" id="sg-art-tit">{t("pantalla_articulos_titulo")}</h2>
              <div className="sg-sheet">
                <ul className="sg-dir-list">
                  {articulos.map((a) => (
                    <li key={a.slug}>
                      <Link prefetch={false} className="sg-dir-row sg-dir-art" href={`/blog/${a.slug}`}>
                        <span className="sg-dir-txt">
                          <span className="sg-dir-tit">{a.titulo}</span>
                          <span className="sg-dir-desc">{a.resumen}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          <p className="sg-legal">{t("pantalla_pie_aviso")}</p>
        </div>
      </main>
    </div>
  );
}
