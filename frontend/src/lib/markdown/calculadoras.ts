import { localeTag, type Locale } from "@/i18n/locale";
import { urlsDeIdiomas } from "@/i18n/rutas";
import {
  aporteNecesario,
  comisionesFondos,
  interesCompuesto,
  mesesHastaObjetivo,
  objetivoFire,
  rentabilidadAnualizada,
  tasaReal,
} from "@/lib/calculos";
import { formatearFechaLarga, type ResultadoActivos } from "@/lib/liga/activos";
import { URL_PUBLICA } from "@/lib/sitio";
import {
  calculadoraPorSlug,
  calculadorasPublicadas,
  otrasCalculadoras,
  type Calculadora,
} from "@/app/(liga)/calculadoras/catalogo";
import { crearFormateadores, formatearDuracion } from "@/app/(liga)/calculadoras/_ui/formato";
import type { TraductorMd } from "./traductor";

// Mismos valores de arranque que los componentes cliente (no se importan desde "use client" en Route Handlers).
export const INICIO_CALCULADORAS = {
  interes: { capital: 0, aporte: 1000, tasa: 7, anios: 20, inflacion: 2.5 },
  objetivo: { objetivo: 100000, anios: 15, capital: 5000, tasa: 6, inflacion: 2.5 },
  fire: { gasto: 2000, retirada: 4, capital: 10000, aporte: 1000, tasa: 7, inflacion: 2.5 },
  comisiones: { capital: 0, aporte: 500, tasa: 7, anios: 25, inflacion: 2.5, comA: 1.5, comB: 0.2 },
  rentabilidad: { inicial: 10000, final: 18000, anios: 7, inflacion: 2.5 },
} as const;

const SUP_MD = { sup: (chunks: string) => `^(${chunks})` };

function urlHtml(ruta: string, idioma: Locale): string {
  return urlsDeIdiomas(URL_PUBLICA, ruta)[idioma];
}

function urlMd(ruta: string, idioma: Locale): string {
  return `${urlHtml(ruta, idioma)}.md`;
}

export function markdownIndiceCalculadoras({
  idioma,
  t,
  conActivos = true,
}: {
  idioma: Locale;
  t: TraductorMd;
  conActivos?: boolean;
}): string {
  const calculadoras = calculadorasPublicadas(conActivos);
  const lineas: string[] = [
    `# ${t.t("calc_indice_titulo")}`,
    "",
    t.t("calc_indice_bajada"),
    "",
    ...calculadoras.map(
      (c) => `- [${t.t(c.claveNombre)}](${urlMd(c.ruta, idioma)}): ${t.t(c.claveTarjetaDesc)}`,
    ),
    "",
    `HTML: ${urlHtml("/calculadoras", idioma)}`,
  ];
  return `${lineas.join("\n")}\n`;
}

function contenidoCalculadora(
  calc: Calculadora,
  idioma: Locale,
  t: TraductorMd,
  ejemploActivos?: ResultadoActivos | null,
): { bajada: string; ejemplo: string; como: string[]; nota: string; extraEnlaces?: string[] } | null {
  const fmt = crearFormateadores(idioma);

  switch (calc.clave) {
    case "interes": {
      const ini = INICIO_CALCULADORAS.interes;
      const res = interesCompuesto({ capital: ini.capital, aporte: ini.aporte, tasaAnual: ini.tasa / 100, anios: ini.anios });
      return {
        bajada: t.t("calc_interes_bajada"),
        ejemplo: t.t("calc_interes_ejemplo", {
          aporte: fmt.eur.format(ini.aporte),
          anios: ini.anios,
          tasa: fmt.pct(ini.tasa),
          final: fmt.eur.format(res.final),
        }),
        como: [
          t.t("calc_interes_como_1"),
          t.markup("calc_interes_como_2", SUP_MD),
          t.t("calc_interes_como_3"),
          t.t("calc_interes_como_4"),
        ],
        nota: t.t("calc_interes_nota"),
      };
    }

    case "objetivo": {
      const ini = INICIO_CALCULADORAS.objetivo;
      const aporte = aporteNecesario({ capital: ini.capital, tasaAnual: ini.tasa / 100, anios: ini.anios, objetivo: ini.objetivo });
      return {
        bajada: t.t("calc_objetivo_bajada"),
        ejemplo: t.t("calc_objetivo_ejemplo", {
          objetivo: fmt.eur.format(ini.objetivo),
          anios: ini.anios,
          capital: fmt.eur.format(ini.capital),
          tasa: fmt.pct(ini.tasa),
          aporte: fmt.eur.format(Math.ceil(aporte)),
        }),
        como: [
          t.t("calc_objetivo_como_1"),
          t.markup("calc_objetivo_como_2", SUP_MD),
          t.t("calc_objetivo_como_3"),
          t.t("calc_objetivo_como_4"),
        ],
        nota: t.t("calc_objetivo_nota"),
      };
    }

    case "fire": {
      const ini = INICIO_CALCULADORAS.fire;
      const objetivo = objetivoFire({ gastoMensual: ini.gasto, retirada: ini.retirada / 100 });
      const real = tasaReal(ini.tasa / 100, ini.inflacion / 100);
      const meses = mesesHastaObjetivo({ capital: ini.capital, aporte: ini.aporte, tasaAnual: real, objetivo });
      const tiempo =
        meses === null ? t.t("calc_fire_nunca") : meses === 0 ? t.t("calc_fire_ya") : formatearDuracion(meses, t.t);
      return {
        bajada: t.t("calc_fire_bajada"),
        ejemplo: t.t("calc_fire_ejemplo", {
          gasto: fmt.eur.format(ini.gasto),
          retirada: fmt.pct(ini.retirada),
          objetivo: fmt.eur.format(objetivo),
          capital: fmt.eur.format(ini.capital),
          aporte: fmt.eur.format(ini.aporte),
          tasa: fmt.pct(ini.tasa),
          tiempo,
        }),
        como: [
          t.t("calc_fire_como_1"),
          t.t("calc_fire_como_2"),
          t.t("calc_fire_como_3"),
          t.t("calc_fire_como_4"),
        ],
        nota: t.t("calc_fire_nota"),
      };
    }

    case "comisiones": {
      const ini = INICIO_CALCULADORAS.comisiones;
      const res = comisionesFondos({
        capital: ini.capital,
        aporte: ini.aporte,
        tasaAnual: ini.tasa / 100,
        anios: ini.anios,
        comisionA: ini.comA / 100,
        comisionB: ini.comB / 100,
      });
      return {
        bajada: t.t("calc_comisiones_bajada"),
        ejemplo: t.t("calc_comisiones_ejemplo", {
          aporte: fmt.eur.format(ini.aporte),
          anios: ini.anios,
          tasa: fmt.pct(ini.tasa),
          comA: fmt.pct(ini.comA),
          comB: fmt.pct(ini.comB),
          coste: fmt.eur.format(Math.abs(res.coste)),
        }),
        como: [
          t.t("calc_comisiones_como_1"),
          t.t("calc_comisiones_como_2"),
          t.t("calc_comisiones_como_3"),
          t.t("calc_comisiones_como_4"),
        ],
        nota: t.t("calc_comisiones_nota"),
      };
    }

    case "rentabilidad": {
      const ini = INICIO_CALCULADORAS.rentabilidad;
      const anual = rentabilidadAnualizada({ inicial: ini.inicial, final: ini.final, anios: ini.anios });
      const real = tasaReal(anual, ini.inflacion / 100);
      const signoPct = (x: number) => `${x > 0 ? "+" : ""}${fmt.pct(x * 100)}`;
      return {
        bajada: t.t("calc_rentabilidad_bajada"),
        ejemplo: t.t("calc_rentabilidad_ejemplo", {
          inicial: fmt.eur.format(ini.inicial),
          final: fmt.eur.format(ini.final),
          anios: ini.anios,
          aniosFmt: fmt.num.format(ini.anios),
          anual: signoPct(anual),
          real: signoPct(real),
          inflacion: fmt.pct(ini.inflacion),
        }),
        como: [
          t.markup("calc_rentabilidad_como_1", SUP_MD),
          t.t("calc_rentabilidad_como_2"),
          t.t("calc_rentabilidad_como_3"),
        ],
        nota: t.t("calc_rentabilidad_nota"),
      };
    }

    case "activos": {
      if (!ejemploActivos) return null;
      const tag = localeTag(idioma);
      const fmtDinero = new Intl.NumberFormat(tag, { style: "currency", currency: ejemploActivos.moneda, maximumFractionDigits: 2 });
      const fmtPct = new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
      const ultimoDato = formatearFechaLarga(ejemploActivos.ultimo_dato, idioma);
      return {
        bajada: t.t("activos_bajada"),
        ejemplo: t.t("activos_ejemplo", {
          ultimoDato,
          importe: fmtDinero.format(ejemploActivos.importe),
          activo: `${ejemploActivos.activo.nombre} (${ejemploActivos.activo.ticker})`,
          compra: formatearFechaLarga(ejemploActivos.activo.compra.dia, idioma),
          venta: formatearFechaLarga(ejemploActivos.activo.venta.dia, idioma),
          final: fmtDinero.format(ejemploActivos.activo.importe_final),
          rentabilidad: fmtPct.format(ejemploActivos.activo.rentabilidad),
          refFinal: fmtDinero.format(ejemploActivos.referencia.importe_final),
        }),
        como: [
          t.t("activos_como_1"),
          t.t("activos_como_2"),
          t.t("activos_como_3"),
          t.t("activos_como_4"),
        ],
        nota: t.t("activos_nota", { ultimoDato }),
        extraEnlaces: [
          `- [${t.t("activos_guia_titulo")}](${urlMd("/aprender/comparar-cartera-con-el-sp-500", idioma)})`,
        ],
      };
    }
  }
}

export function markdownCalculadora({
  slug,
  idioma,
  t,
  ejemploActivos,
  conActivos = true,
}: {
  slug: string;
  idioma: Locale;
  t: TraductorMd;
  ejemploActivos?: ResultadoActivos | null;
  conActivos?: boolean;
}): string | null {
  const calc = calculadoraPorSlug(slug);
  if (!calc) return null;

  const cuerpo = contenidoCalculadora(calc, idioma, t, ejemploActivos);
  if (!cuerpo) return null;

  const otras = otrasCalculadoras(calc.slug, conActivos).map(
    (c) => `- [${t.t(c.claveNombre)}](${urlMd(c.ruta, idioma)}): ${t.t(c.claveTarjetaDesc)}`,
  );

  const lineas: string[] = [
    `# ${t.t(calc.claveH1)}`,
    "",
    `${cuerpo.bajada} ${cuerpo.ejemplo}`,
    "",
    `## ${t.t("calc_como_titulo")}`,
    "",
    ...cuerpo.como.flatMap((p) => [p, ""]),
    cuerpo.nota,
    "",
    `## ${t.t("calc_relacionadas_titulo")}`,
    "",
    ...otras,
    `- [${t.t("calc_ver_todas")}](${urlMd("/calculadoras", idioma)})`,
    ...(cuerpo.extraEnlaces ?? []),
    "",
    `HTML: ${urlHtml(calc.ruta, idioma)}`,
  ];
  return `${lineas.join("\n")}\n`;
}
