import { miles } from "@vennett/liga-dominio";
import type { Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import { pasanConRoe, type CicloAprender, type MercadoAprender } from "@/lib/aprender";
import { AUTOR_PUBLICO, LINKEDIN_AUTOR, URL_PUBLICA } from "@/lib/sitio";
import { CALCULADORA_GUIA, GUIAS_GENERALES, GUIA_RELACIONADA, SECCIONES_GUIA, guiasVisibles, todasLasGuias, type Guia } from "@/app/(liga)/aprender/guias";
import type { TraductorMd } from "./traductor";

// Mismas fuentes que `CuerpoGuia` en aprender/_ui/Guias.tsx.
const FUENTES_10Q = [
  { clave: "learn_g6_f1", url: "https://www.sec.gov/divisions/corpfin/forms/10q.htm" },
  { clave: "learn_g6_f2", url: "https://www.investor.gov/introduction-investing/investing-basics/glossary/form-10-q" },
  { clave: "learn_g6_f3", url: "https://www.sec.gov/about/reports-publications/beginners-guide-financial-statements" },
  { clave: "learn_g6_f4", url: "https://www.sec.gov/edgar/search/" },
  { clave: "learn_g6_f5", url: "https://investor.nvidia.com" },
] as const;

const NEGRITA_MD = { b: (chunks: string) => `**${chunks}**` };

function urlHtml(ruta: string, idioma: Locale): string {
  return urlsDeIdiomas(URL_PUBLICA, ruta)[idioma];
}

function urlMd(ruta: string, idioma: Locale): string {
  return `${urlHtml(ruta, idioma)}.md`;
}

function seccion(titulo: string, texto: string): string[] {
  return [`## ${titulo}`, "", texto, ""];
}

function cuerpoGuia({
  guia,
  idioma,
  t,
  ciclo,
  mercado,
}: {
  guia: Guia;
  idioma: Locale;
  t: TraductorMd;
  ciclo?: CicloAprender | null;
  mercado?: MercadoAprender | null;
}): string[] {
  const { clave } = guia;

  if (clave === "g1") {
    const casas = (["alpha", "omega", "lambda"] as const).map(
      (c) => `- **${t.t(`learn_g1_${c}_t`)}**: ${t.t(`learn_g1_${c}_d`)}`,
    );
    return [
      ...seccion(t.t("learn_g1_ano_t"), t.markup("learn_g1_ano_d", NEGRITA_MD)),
      ...seccion(t.t("learn_g1_indice_t"), t.t("learn_g1_indice_d")),
      `## ${t.t("learn_g1_casa_t")}`,
      "",
      ...casas,
      "",
      t.t("learn_g1_casa_nota"),
      "",
    ];
  }

  if (clave === "g2") {
    const pasos = (["idea", "reglas", "criterios", "cartera", "revisar"] as const).map(
      (p, i) => `${i + 1}. **${t.t(`learn_g2_${p}_t`)}**: ${t.t(`learn_g2_${p}_d`)}`,
    );
    const bloques: string[] = [...pasos, ""];
    if (mercado && mercado.total > 0) {
      const umbral = mercado.roe.defecto;
      const pasan = pasanConRoe(mercado, umbral);
      const lineaRoe = `${t.t("learn_g2_regla")} (${t.t("learn_g2_valor", { umbral })}): ${pasan === null ? "" : `${miles(pasan, idioma)} `}${t.t("learn_g2_pasan", { umbral, total: miles(mercado.total, idioma) })}.`;
      bloques.push(`## ${t.t("learn_g2_prueba_t")}`, "", lineaRoe, "", t.t("learn_g2_fuente"), "");
    }
    return bloques;
  }

  if (clave === "g3") {
    const horaNY = new Intl.DateTimeFormat(idioma, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "America/New_York",
    });
    const hitos: Array<{ iso: string | null; titulo: string; texto: string; ventana?: string }> = [
      { iso: ciclo?.escaneo ?? null, titulo: t.t("learn_g3_escaneo_t"), texto: t.t("learn_g3_escaneo_d") },
      { iso: ciclo?.cierre_jornada ?? null, titulo: t.t("learn_g3_cierre_t"), texto: t.t("learn_g3_cierre_d") },
      {
        iso: ciclo?.corte ?? null,
        titulo: t.t("learn_g3_corte_t"),
        texto: t.t("learn_g3_corte_d"),
        ventana: t.t("learn_g3_ventana"),
      },
      { iso: ciclo?.cierre_cambios ?? null, titulo: t.t("learn_g3_cambios_t"), texto: t.t("learn_g3_cambios_d") },
      { iso: ciclo?.apertura ?? null, titulo: t.t("learn_g3_apertura_t"), texto: t.t("learn_g3_apertura_d") },
    ];
    const lista = hitos.flatMap((h) => {
      const marca = h.iso ? ` (${t.t("learn_g3_ny", { hora: horaNY.format(new Date(h.iso)) })})` : "";
      const lineas = [`- **${h.titulo}**${marca}: ${h.texto}`];
      if (h.ventana) lineas.push(`  - ${h.ventana}`);
      return lineas;
    });
    return [...lista, "", ...seccion(t.t("learn_g3_porque_t"), t.t("learn_g3_porque_d"))];
  }

  if (clave === "g4") {
    const bloques: string[] = [...seccion(t.t("learn_g4_rent_t"), t.t("learn_g4_rent_d"))];
    if (ciclo) {
      const banda = new Intl.NumberFormat(idioma).format(Number(ciclo.puntos.banda));
      bloques.push(
        `## ${t.t("learn_g4_puntos_t")}`,
        "",
        t.t("learn_g4_puntos_intro"),
        "",
        t.markup("learn_g4_puntos_d", {
          banda,
          gana: ciclo.puntos.gana,
          empata: ciclo.puntos.empata,
          pierde: ciclo.puntos.pierde,
          ...NEGRITA_MD,
        }),
        "",
      );
    }
    bloques.push(
      ...seccion(t.t("learn_g4_jornadas_t"), t.t("learn_g4_jornadas_d")),
      t.t("learn_g4_provisional"),
      "",
      `- [${t.t("learn_ir_clasificacion").replace(/\s*›$/, "")}](${urlHtml("/liga", idioma)})`,
      "",
    );
    return bloques;
  }

  const secciones = SECCIONES_GUIA[clave];
  if (secciones) {
    const cuerpo = Array.from({ length: secciones }, (_, i) => i + 1).flatMap((i) =>
      seccion(t.t(`learn_${clave}_s${i}_t`), t.t(`learn_${clave}_s${i}_d`)),
    );
    const hermana = GUIAS_GENERALES.find((g) => g.clave === GUIA_RELACIONADA[clave]);
    if (hermana) {
      cuerpo.push(`- [${t.t(`learn_${hermana.clave}_t`)}](${urlHtml(`/aprender/${hermana.slug}`, idioma)}): ${t.t(`learn_${clave}_rel_d`)}`, "");
    }
    const calc = CALCULADORA_GUIA[clave];
    // La de activos depende de que haya datos y la sirve su propia página.
    if (calc && calc !== "activos") {
      cuerpo.push(`- [${t.t(`learn_${clave}_calc_t`)}](${urlHtml(`/calculadoras/${calc}`, idioma)}): ${t.t(`learn_${clave}_calc_d`)}`, "");
    }
    return cuerpo;
  }

  if (clave === "g6") {
    const urlNvda = `${URL_PUBLICA}${idioma === "en" ? "/en" : ""}/blog/nvda-10q-retraso`;
    return [
      `## ${t.t("learn_g6_que_t")}`,
      "",
      t.t("learn_g6_que_d1"),
      "",
      t.t("learn_g6_que_d2"),
      "",
      t.t("learn_g6_que_d3"),
      "",
      ...seccion(t.t("learn_g6_donde_t"), t.t("learn_g6_donde_d")),
      `## ${t.t("learn_g6_mirar_t")}`,
      "",
      t.t("learn_g6_mirar_d"),
      "",
      ...[1, 2, 3, 4, 5].map((i) => `${i}. **${t.t(`learn_g6_m${i}_t`)}** ${t.t(`learn_g6_m${i}_d`)}`),
      "",
      ...seccion(t.t("learn_g6_no_t"), t.t("learn_g6_no_d")),
      `## ${t.t("learn_g6_ej_t")}`,
      "",
      t.t("learn_g6_ej_d1"),
      "",
      t.t("learn_g6_ej_d2"),
      "",
      ...seccion(
        t.t("learn_g6_prac_t"),
        t.markup("learn_g6_prac_d", { articulo: (chunks) => `[${chunks}](${urlNvda})` }),
      ),
      t.t("learn_g6_aviso"),
      "",
      `## ${t.t("learn_g6_fuentes_t")}`,
      "",
      ...FUENTES_10Q.map((f) => `- [${t.t(f.clave)}](${f.url})`),
      "",
    ];
  }

  return [];
}

export function markdownGuia({
  slug,
  idioma,
  t,
  ciclo,
  mercado,
}: {
  slug: string;
  idioma: Locale;
  t: TraductorMd;
  ciclo?: CicloAprender | null;
  mercado?: MercadoAprender | null;
}): string | null {
  const guia = todasLasGuias().find((g) => g.slug === slug);
  if (!guia) return null;

  const esGeneral = GUIAS_GENERALES.some((g) => g.slug === slug);
  const visibles = guiasVisibles();
  const indice = visibles.findIndex((g) => g.slug === slug);
  const siguiente = indice >= 0 ? visibles[indice + 1] : undefined;

  const enlaces: string[] = [];
  if (esGeneral) {
    for (const otra of GUIAS_GENERALES.filter((x) => x.slug !== slug)) {
      enlaces.push(`- [${t.t(`learn_${otra.clave}_t`)}](${urlMd(`/aprender/${otra.slug}`, idioma)})`);
    }
    enlaces.push(`- [${t.t("learn_gen_volver")}](${urlHtml("/aprender", idioma)})`);
  } else if (siguiente) {
    enlaces.push(`- ${t.t("learn_siguiente")}: [${t.t(`learn_${siguiente.clave}_t`)}](${urlMd(`/aprender/${siguiente.slug}`, idioma)})`);
  } else {
    enlaces.push(`- [${t.t("learn_fin_accion")}](${urlHtml("/crear", idioma)})`);
  }

  const firma = t.markup("firma_articulo", {
    autor: AUTOR_PUBLICO,
    nombre: (chunks) => `[${chunks}](${LINKEDIN_AUTOR})`,
    quienes: (chunks) => `[${chunks}](${urlHtml("/quienes-somos", idioma)})`,
    politica: (chunks) => `[${chunks}](${urlHtml("/politica-editorial", idioma)})`,
  });

  const lineas: string[] = [
    `# ${t.t(`learn_${guia.clave}_t`)}`,
    "",
    `${t.t("learn_minutos", { n: guia.minutos })} · ${AUTOR_PUBLICO}`,
    "",
    t.t(`learn_${guia.clave}_lead`),
    "",
    ...cuerpoGuia({ guia, idioma, t, ciclo, mercado }),
    firma,
    "",
    ...enlaces,
    "",
    `HTML: ${urlHtml(`/aprender/${guia.slug}`, idioma)}`,
  ];
  return `${lineas.join("\n")}\n`;
}
