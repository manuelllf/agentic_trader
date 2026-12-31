import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { localeTag, normalizeLocale } from "@/i18n/locale";
import {
  formatearFechaLarga,
  leerCatalogoActivos,
  leerEjemploActivos,
} from "@/lib/liga/activos";
import { leerPortadaDemo } from "@/lib/liga/portada";
import { calculadoraPorClave } from "../catalogo";
import { ComoSeCalcula } from "../_ui/ComoSeCalcula";
import { MarcoCalculadora } from "../_ui/MarcoCalculadora";
import { PreguntasFrecuentes, preguntasDeCalculadora } from "../_ui/FaqCalculadora";
import { metadataCalculadora } from "../_ui/metadatos";
import { CalculadoraActivos } from "./CalculadoraActivos";

const CALC = calculadoraPorClave("activos");

export async function generateMetadata() {
  const [t, idioma] = await Promise.all([getTranslations(), getLocale()]);
  return metadataCalculadora(CALC, idioma, (c, v) => t(c, v));
}

export default async function PaginaActivos() {
  const [t, locale, ejemplo, catalogo] = await Promise.all([
    getTranslations(),
    getLocale(),
    leerEjemploActivos("EUR"),
    leerCatalogoActivos(),
  ]);

  // Sin datos reales o con la calculadora apagada no se publica con datos inventados.
  if (!ejemplo || ejemplo.estado !== "ok" || !ejemplo.resultado || !catalogo || catalogo.activos.length === 0) {
    notFound();
  }

  const idioma = normalizeLocale(locale) ?? "es";
  const demo = await leerPortadaDemo(idioma);
  const tag = localeTag(idioma);
  const res = ejemplo.resultado;
  const traductor = (c: string, v?: Record<string, string | number>) => t(c, v);

  const fmtDinero = new Intl.NumberFormat(tag, {
    style: "currency",
    currency: res.moneda,
    maximumFractionDigits: 2,
    useGrouping: "always",
  });
  const fmtPct = new Intl.NumberFormat(tag, {
    style: "percent",
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  });

  const ultimoDato = formatearFechaLarga(res.ultimo_dato, idioma);
  const ejemploResuelto = t("activos_ejemplo", {
    ultimoDato,
    importe: fmtDinero.format(res.importe),
    activo: `${res.activo.nombre} (${res.activo.ticker})`,
    compra: formatearFechaLarga(res.activo.compra.dia, idioma),
    venta: formatearFechaLarga(res.activo.venta.dia, idioma),
    final: fmtDinero.format(res.activo.importe_final),
    rentabilidad: fmtPct.format(res.activo.rentabilidad),
    refFinal: fmtDinero.format(res.referencia.importe_final),
  });

  const parrafosComo = [
    t("activos_como_1"),
    t("activos_como_2"),
    t("activos_como_3"),
    t("activos_como_4"),
  ];
  const faq = preguntasDeCalculadora(CALC.clave, traductor);

  return (
    <MarcoCalculadora
      calculadora={CALC}
      idioma={idioma}
      t={traductor}
      bajada={t("activos_bajada")}
      ejemploResuelto={ejemploResuelto}
      nota={t("activos_nota", { ultimoDato })}
      demo={demo}
      faq={faq}
      comoSeCalcula={
        <>
          <ComoSeCalcula
            titulo={t("calc_como_titulo")}
            textoVer={t("calc_ver")}
            textoOcultar={t("calc_ocultar")}
            parrafos={parrafosComo}
          />
          <PreguntasFrecuentes titulo={t("calc_faq_titulo")} faq={faq} />
        </>
      }
    >
      <CalculadoraActivos ejemploInicial={res} catalogo={catalogo} />
    </MarcoCalculadora>
  );
}
