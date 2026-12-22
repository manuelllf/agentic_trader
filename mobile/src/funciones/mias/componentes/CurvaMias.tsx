import { useId, useMemo, useState } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import Svg, { Defs, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { calcularCurva, type PuntoRebasado } from "../modelo/curva";
import { fechaLarga } from "../modelo/seguimiento";

type Props = {
  puntos: readonly PuntoRebasado[];
  colorEscudo: string;
  muyBajo?: boolean;
};

const HUECO_ETIQUETAS = 92;

/**
 * Curva suave sin ejes (maqueta `trazo()`): estrategia en tinta, S&P gris discontinuo,
 * degradado con el color del escudo y etiquetas al final que no se pisan.
 */
export function CurvaMias({ puntos, colorEscudo, muyBajo = false }: Props) {
  const { color } = useTema();
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [caja, setCaja] = useState({ ancho: 0, alto: 0 });

  const alMedir = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0 && (Math.abs(width - caja.ancho) > 1 || Math.abs(height - caja.alto) > 1)) {
      setCaja({ ancho: width, alto: height });
    }
  };

  const anchoSvg = Math.max(40, caja.ancho - HUECO_ETIQUETAS);
  const altoSvg = Math.max(50, caja.alto);

  const datos = useMemo(
    () => (caja.ancho > 0 && caja.alto > 0 ? calcularCurva(puntos, anchoSvg, altoSvg) : null),
    [puntos, anchoSvg, altoSvg, caja.ancho, caja.alto],
  );

  if (puntos.length < 2) {
    return (
      <View style={[styles.caja, styles.vacia, muyBajo && styles.cajaMuyBaja]}>
        <Text style={[styles.sinDatos, { color: color.muted }]}>{t("mias_sin_datos_curva")}</Text>
      </View>
    );
  }

  const gradId = `cg-${uid}`;
  const maskGradId = `cmg-${uid}`;
  const maskId = `cm-${uid}`;
  const ultimo = puntos[puntos.length - 1]!;
  const pctTxt = (v: number) => `${signo(v, 1, locale)}${locale === "en" ? "%" : "\u00A0%"}`;

  return (
    <View
      style={[styles.caja, muyBajo && styles.cajaMuyBaja]}
      onLayout={alMedir}
      accessible
      accessibilityLabel={t("mias_curva_aria_valores", {
        fecha: fechaLarga(ultimo.dia, locale),
        estrategia: pctTxt(ultimo.e),
        sp500: pctTxt(ultimo.s),
      })}
    >
      {datos && (
        <>
          <Svg width={anchoSvg} height={altoSvg} style={styles.svg}>
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colorEscudo} stopOpacity={0.42} />
                <Stop offset="1" stopColor={colorEscudo} stopOpacity={0} />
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

            <Path d={datos.caminoArea} fill={`url(#${gradId})`} mask={`url(#${maskId})`} />
            <Path
              d={datos.caminoSp}
              fill="none"
              stroke={color.muted}
              strokeWidth={1.6}
              strokeDasharray="2 5"
              strokeLinecap="round"
            />
            <Path
              d={datos.caminoPropia}
              fill="none"
              stroke={color.ink}
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>

          <View
            pointerEvents="none"
            style={[
              styles.punto,
              {
                backgroundColor: color.ink,
                top: `${datos.yPropiaPct}%`,
              },
            ]}
          />

          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.etiqueta,
              styles.etiquetaPropia,
              { color: color.ink, top: `${datos.etiqPropiaPct}%` },
            ]}
          >
            {`${signo(datos.finalPropia, 1, locale)}${locale === "en" ? "%" : "\u00A0%"}`}
          </Text>

          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.etiqueta,
              { color: color.muted, top: `${datos.etiqSpPct}%` },
            ]}
          >
            {`S&P ${signo(datos.finalSp, 1, locale)}${locale === "en" ? "%" : "\u00A0%"}`}
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  caja: {
    position: "relative",
    flex: 1,
    minHeight: 76,
    marginTop: 10,
    marginHorizontal: -16,
  },
  cajaMuyBaja: { minHeight: 50, marginTop: 4 },
  vacia: { alignItems: "center", justifyContent: "center", paddingHorizontal: 24 },
  sinDatos: { fontSize: 15, textAlign: "center" },
  svg: { position: "absolute", left: 0, top: 0 },
  punto: {
    position: "absolute",
    right: HUECO_ETIQUETAS - 5,
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: -5,
  },
  etiqueta: {
    position: "absolute",
    right: 4,
    width: HUECO_ETIQUETAS - 12,
    marginTop: -9,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
  },
  etiquetaPropia: {
    fontSize: 15,
    fontWeight: "700",
  },
});
