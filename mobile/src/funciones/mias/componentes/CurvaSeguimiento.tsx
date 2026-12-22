import { useId, useMemo, useState } from "react";
import { PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { trazoCurva } from "../modelo/curva";
import {
  fechaLarga,
  porcentajeSeguimiento,
  puntosDeSerie,
  type PuntoTres,
  type SerieApi,
} from "../modelo/seguimiento";

const HUECO_ETIQUETAS = 108;
const MARGEN = 8;
const SEP_PCT = 17;

type Etiqueta = { clave: "c" | "s" | "e"; y: number; texto: string; propia: boolean };

function FilaLectura({ tipo, texto, valor }: { tipo: "c" | "s" | "e"; valor: string; texto: string }) {
  const { color } = useTema();
  return (
    <View style={styles.filaLectura}>
      {tipo === "s" ? (
        <View style={[styles.swSp, { borderTopColor: color.muted }]} />
      ) : (
        <View style={[styles.sw, { backgroundColor: tipo === "e" ? color.accent : color.ink }]} />
      )}
      <Text numberOfLines={1} style={[styles.lecturaTexto, { color: color.ink }]}>{texto}</Text>
      <Text style={[styles.lecturaValor, { color: color.ink }]}>{valor}</Text>
    </View>
  );
}

/** Curva de Comparar explorable al tacto: guía, punto y tarjeta con los tres valores, como en la web. */
export function CurvaSeguimiento({
  serie,
  etiquetaEstrategia,
}: {
  serie: SerieApi;
  etiquetaEstrategia: string | null;
}) {
  const { color } = useTema();
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [caja, setCaja] = useState({ ancho: 0, alto: 0 });
  const [cursor, setCursor] = useState<{ i: number; fraccion: number } | null>(null);

  const puntos = useMemo(() => puntosDeSerie(serie), [serie]);

  const alMedir = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0 && (Math.abs(width - caja.ancho) > 1 || Math.abs(height - caja.alto) > 1)) {
      setCaja({ ancho: width, alto: height });
    }
  };

  const anchoParaTacto = Math.max(40, caja.ancho - HUECO_ETIQUETAS);
  const respondedor = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderGrant: (e) => {
          if (puntos.length < 2 || anchoParaTacto <= 0) return;
          const fraccion = Math.max(0, Math.min(1, e.nativeEvent.locationX / anchoParaTacto));
          setCursor({ i: Math.round(fraccion * (puntos.length - 1)), fraccion });
        },
        onPanResponderMove: (e) => {
          if (puntos.length < 2 || anchoParaTacto <= 0) return;
          const fraccion = Math.max(0, Math.min(1, e.nativeEvent.locationX / anchoParaTacto));
          setCursor({ i: Math.round(fraccion * (puntos.length - 1)), fraccion });
        },
      }),
    [puntos, anchoParaTacto],
  );

  if (puntos.length < 2) {
    const textoVacio = serie.inicio
      ? t("seguimiento_curva_desde", { fecha: fechaLarga(serie.inicio, locale) })
      : t("seguimiento_sin_datos_curva");
    return (
      <View style={[styles.caja, styles.vacia]}>
        <Text style={[styles.sinDatos, { color: color.muted }]}>{textoVacio}</Text>
      </View>
    );
  }

  const anchoSvg = Math.max(40, caja.ancho - HUECO_ETIQUETAS);
  const altoSvg = Math.max(60, caja.alto);
  const hayEstrategia = Boolean(etiquetaEstrategia) && puntos.some((p) => p.e !== null);
  const todos = puntos.flatMap((p) => (p.e !== null ? [p.c, p.s, p.e] : [p.c, p.s]));
  todos.push(0);
  const minOriginal = Math.min(...todos);
  const maxOriginal = Math.max(...todos);
  const pad = (maxOriginal - minOriginal) * 0.16 || 1;
  const lo = minOriginal - pad;
  const hi = maxOriginal + pad;
  const rango = hi - lo || 1;
  const yPct = (v: number) => ((MARGEN + ((hi - v) * (altoSvg - 2 * MARGEN)) / rango) * 100) / altoSvg;

  const caminoC = trazoCurva(puntos.map((p) => p.c), anchoSvg, altoSvg, lo, hi, MARGEN);
  const caminoS = trazoCurva(puntos.map((p) => p.s), anchoSvg, altoSvg, lo, hi, MARGEN);
  // La estrategia solo se dibuja desde su primer valor real: antes no había línea.
  const primerE = puntos.findIndex((p) => p.e !== null);
  const valoresE = primerE >= 0 ? puntos.slice(primerE).map((p) => p.e as number) : [];
  const hayLineaE = hayEstrategia && valoresE.length >= 2;
  const anchoE = puntos.length > 1
    ? (anchoSvg * (valoresE.length - 1)) / (puntos.length - 1)
    : 0;
  const xE = puntos.length > 1 && primerE > 0 ? (primerE * anchoSvg) / (puntos.length - 1) : 0;
  const caminoE = hayLineaE
    ? trazoCurva(valoresE, anchoE, altoSvg, lo, hi, MARGEN)
    : "";
  const caminoArea = `${caminoC}L${anchoSvg} ${altoSvg}L0 ${altoSvg}Z`;

  const final: PuntoTres = puntos[puntos.length - 1]!;
  let etiquetas: Etiqueta[] = [
    { clave: "c", y: yPct(final.c), texto: porcentajeSeguimiento(final.c, 1, locale), propia: true },
    { clave: "s", y: yPct(final.s), texto: `${t("seguimiento_sp500")} ${porcentajeSeguimiento(final.s, 1, locale)}`, propia: false },
  ];
  if (hayLineaE && final.e !== null) {
    etiquetas.push({
      clave: "e",
      y: yPct(final.e),
      texto: t("seguimiento_etiqueta_estrategia", { valor: porcentajeSeguimiento(final.e, 1, locale) }),
      propia: false,
    });
  }
  etiquetas = etiquetas.sort((a, b) => a.y - b.y);
  for (let i = 1; i < etiquetas.length; i += 1) {
    if (etiquetas[i]!.y - etiquetas[i - 1]!.y < SEP_PCT) {
      etiquetas[i]!.y = Math.min(94, etiquetas[i - 1]!.y + SEP_PCT);
    }
  }

  const activo = cursor && puntos[cursor.i]
    ? { i: cursor.i, fraccion: cursor.fraccion, punto: puntos[cursor.i]! }
    : null;

  const ultimoIdx = puntos.length - 1;
  const puntoTexto = activo?.punto ?? final;
  const textoValor = puntoTexto.fecha
    ? `${fechaLarga(puntoTexto.fecha, locale)} · ${t("seguimiento_tu_cartera")} ${porcentajeSeguimiento(puntoTexto.c, 1, locale)} · ${t("seguimiento_sp500")} ${porcentajeSeguimiento(puntoTexto.s, 1, locale)}${hayEstrategia && etiquetaEstrategia && puntoTexto.e !== null ? ` · ${etiquetaEstrategia} ${porcentajeSeguimiento(puntoTexto.e, 1, locale)}` : ""}`
    : undefined;
  const moverA11y = (nuevoI: number) => {
    const i = Math.max(0, Math.min(ultimoIdx, nuevoI));
    setCursor({ i, fraccion: ultimoIdx > 0 ? i / ultimoIdx : 0 });
  };

  const gradId = `scg-${uid}`;
  const maskGradId = `scmg-${uid}`;
  const maskId = `scm-${uid}`;
  const listo = caja.ancho > 0 && caja.alto > 0;

  return (
    <View style={styles.caja} onLayout={alMedir}>
      {listo ? (
        <View style={styles.fila}>
          <View
            style={styles.zonaCurva}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={t("seguimiento_curva_aria")}
            accessibilityValue={{
              min: 0,
              max: ultimoIdx,
              now: activo?.i ?? ultimoIdx,
              text: textoValor,
            }}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }, { name: "escape" }]}
            onAccessibilityAction={(e) => {
              const base = activo?.i ?? ultimoIdx;
              if (e.nativeEvent.actionName === "increment") moverA11y(base + 1);
              else if (e.nativeEvent.actionName === "decrement") moverA11y(base - 1);
              else if (e.nativeEvent.actionName === "escape") setCursor(null);
            }}
            {...respondedor.panHandlers}
          >
            <Svg width={anchoSvg} height={altoSvg} style={styles.svg}>
              <Defs>
                <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={color.accent} stopOpacity={0.42} />
                  <Stop offset="1" stopColor={color.accent} stopOpacity={0} />
                </LinearGradient>
                <LinearGradient id={maskGradId} x1="0" y1="0" x2="1" y2="0">
                  <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
                  <Stop offset="0.72" stopColor="#FFFFFF" stopOpacity={1} />
                  <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                </LinearGradient>
                <Mask id={maskId}>
                  <Rect x={0} y={0} width={anchoSvg} height={altoSvg} fill={`url(#${maskGradId})`} />
                </Mask>
              </Defs>
              <Path d={caminoArea} fill={`url(#${gradId})`} mask={`url(#${maskId})`} />
              <Path d={caminoS} fill="none" stroke={color.muted} strokeWidth={1.6} strokeDasharray="2 5" strokeLinecap="round" />
              {caminoE ? (
                <G transform={`translate(${xE} 0)`}>
                  <Path d={caminoE} fill="none" stroke={color.accent} strokeWidth={1.8} strokeLinecap="round" />
                </G>
              ) : null}
              <Path d={caminoC} fill="none" stroke={color.ink} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>

            <View
              pointerEvents="none"
              style={[styles.puntoFinal, { backgroundColor: color.ink, top: `${yPct(final.c)}%` }]}
            />
            {activo ? (
              <>
                <View
                  pointerEvents="none"
                  style={[
                    styles.guia,
                    { borderLeftColor: color.muted, left: activo.fraccion * anchoSvg },
                  ]}
                />
                <View
                  pointerEvents="none"
                  style={[
                    styles.punto,
                    {
                      backgroundColor: color.ink,
                      borderColor: color.surface,
                      left: activo.fraccion * anchoSvg,
                      top: `${yPct(activo.punto.c)}%`,
                    },
                  ]}
                />
                <View
                  pointerEvents="none"
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[styles.lectura, { backgroundColor: color.surface2 }]}
                >
                  {activo.punto.fecha ? (
                    <Text style={[styles.lecturaFecha, { color: color.muted }]}>
                      {fechaLarga(activo.punto.fecha, locale)}
                    </Text>
                  ) : null}
                  <FilaLectura tipo="c" texto={t("seguimiento_tu_cartera")} valor={porcentajeSeguimiento(activo.punto.c, 1, locale)} />
                  {hayEstrategia && etiquetaEstrategia && activo.punto.e !== null ? (
                    <FilaLectura tipo="e" texto={etiquetaEstrategia} valor={porcentajeSeguimiento(activo.punto.e, 1, locale)} />
                  ) : null}
                  <FilaLectura tipo="s" texto={t("seguimiento_sp500")} valor={porcentajeSeguimiento(activo.punto.s, 1, locale)} />
                </View>
              </>
            ) : null}
          </View>

          <View
            style={styles.columnaEtiquetas}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {etiquetas.map((etq) => (
              <Text
                key={etq.clave}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  styles.etiqueta,
                  etq.propia ? styles.etiquetaPropia : null,
                  { color: etq.propia ? color.ink : color.muted, top: `${etq.y}%` },
                ]}
              >
                {etq.texto}
              </Text>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { height: 170, marginTop: 12 },
  vacia: { alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  sinDatos: { fontSize: 15, textAlign: "center" },
  fila: { flex: 1, flexDirection: "row" },
  zonaCurva: { flex: 1, position: "relative" },
  svg: { position: "absolute", left: 0, top: 0 },
  columnaEtiquetas: { width: HUECO_ETIQUETAS, position: "relative" },
  etiqueta: {
    position: "absolute",
    right: 4,
    width: HUECO_ETIQUETAS - 12,
    marginTop: -9,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
  },
  etiquetaPropia: { fontSize: 15, fontWeight: "700" },
  puntoFinal: {
    position: "absolute",
    right: -5,
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: -5,
  },
  guia: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 0,
    borderLeftWidth: 1,
    borderStyle: "dashed",
  },
  punto: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    marginLeft: -6,
    marginTop: -6,
  },
  lectura: {
    position: "absolute",
    top: 8,
    left: 8,
    minWidth: 186,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    gap: 2,
  },
  lecturaFecha: { fontSize: 15, lineHeight: 20 },
  filaLectura: { flexDirection: "row", alignItems: "center", gap: 8 },
  sw: { width: 22, height: 3, borderRadius: 2 },
  swSp: { width: 22, height: 0, borderTopWidth: 2, borderStyle: "dotted" },
  lecturaTexto: { fontSize: 13, lineHeight: 19, flexShrink: 1 },
  lecturaValor: { marginLeft: "auto", fontSize: 13, lineHeight: 19, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
