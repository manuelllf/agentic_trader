import { useId, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { Animated, Platform, StyleSheet, Text, View } from "react-native";
import { GlassContainer, isLiquidGlassAvailable } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";
import { HaloAmbiental } from "./HaloAmbiental";
import { Marca } from "./Marca";

// Cabecera de la maqueta: 8 arriba, fila de 44 y 8 abajo, bajo la zona segura.
const FILA = 44;
const ALTO_CABECERA = 8 + FILA + 8;
// A partir de este desplazamiento el título grande se ha ido y el título pequeño ocupa el sello.
const UMBRAL = 36;
// El velo de la cabecera baja 28 px por debajo de ella y se desvanece (maqueta: `.cab::before`).
const VELO = 28;

type Props = {
  titulo: string;
  /** Línea gris bajo el título grande (p. ej. «Jornada 5 de 52 · Temporada 1»). */
  subtitulo?: string;
  /** Control de la izquierda (atrás o menú). */
  izquierda?: ReactNode;
  /** Controles de la derecha (campana, «+»…). */
  derecha?: ReactNode;
  children: ReactNode;
  refreshControl?: ComponentProps<typeof Animated.ScrollView>["refreshControl"];
  /** Año del sello. Por defecto, el actual. */
  anio?: number;
  /**
   * Cabecera con sello y título grande (solo Liga en las maquetas). Sin él, cabecera centrada: el título
   * pequeño siempre en la barra, sin título grande (Privadas, Crear, Mías y Cuenta).
   */
  sello?: boolean;
  /** Aire extra al final para un accesorio que flota sobre la barra (la cápsula de Crear). */
  extraAbajo?: number;
};

const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

/**
 * Pantalla de primer nivel, calcada a las maquetas. Con `sello` (Liga): sello de la marca centrado a la altura
 * de la campana, título grande debajo y, al bajar, el título pequeño se funde en el sitio del sello. Sin él:
 * cabecera centrada. En ambas, el contenido se desvanece bajo un velo del color de fondo al pasar por debajo.
 */
export function PaginaNivel({ titulo, subtitulo, izquierda, derecha, children, refreshControl, anio, sello: conSello = false, extraAbajo = 0 }: Props) {
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  const veloId = `velo-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [y] = useState(() => new Animated.Value(0));

  // Memoizar nodos y evento nativo evita recrearlos en cada render y saturar NativeAnimatedModule.
  const { velo, tituloPequeno, sello, tituloGrande, alDesplazar } = useMemo(() => ({
    velo: y.interpolate({ inputRange: conSello ? [UMBRAL - 8, UMBRAL] : [0, 12], outputRange: [0, 1], extrapolate: "clamp" }),
    tituloPequeno: conSello ? y.interpolate({ inputRange: [UMBRAL - 4, UMBRAL + 12], outputRange: [0, 1], extrapolate: "clamp" }) : 1,
    sello: y.interpolate({ inputRange: [UMBRAL - 4, UMBRAL + 12], outputRange: [1, 0], extrapolate: "clamp" }),
    tituloGrande: y.interpolate({ inputRange: [0, UMBRAL], outputRange: [1, 0], extrapolate: "clamp" }),
    alDesplazar: Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true }),
  }), [y, conSello]);

  const altura = zona.top + ALTO_CABECERA;

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <View style={[styles.barra, { height: altura, paddingTop: zona.top + 8 }]} pointerEvents="box-none">
        <Animated.View style={[styles.velo, { height: altura + VELO, opacity: velo }]} pointerEvents="none">
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={veloId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color.bg} stopOpacity={1} />
                <Stop offset="0.55" stopColor={color.bg} stopOpacity={0.7} />
                <Stop offset="1" stopColor={color.bg} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${veloId})`} />
          </Svg>
        </Animated.View>
        <View style={styles.fila} pointerEvents="box-none">
          <View style={styles.lado}>{izquierda}</View>
          <View style={styles.centro} pointerEvents="none">
            {conSello && (
              <Animated.View style={[styles.sello, { opacity: sello }]}>
                <Marca alto={17} />
                <View style={[styles.separador, { backgroundColor: color.line2 }]} />
                <Text style={[styles.anio, { color: color.brass }]}>{anio ?? new Date().getFullYear()}</Text>
              </Animated.View>
            )}
            <Animated.Text accessibilityRole="header" numberOfLines={1} style={[styles.tituloPequeno, { color: color.ink, opacity: tituloPequeno }]}>
              {titulo}
            </Animated.Text>
          </View>
          {VIDRIO && derecha ? (
            <GlassContainer spacing={8} style={[styles.lado, styles.derecha]}>
              {derecha}
            </GlassContainer>
          ) : (
            <View style={[styles.lado, styles.derecha]}>{derecha}</View>
          )}
        </View>
      </View>
      <Animated.ScrollView
        onScroll={alDesplazar}
        scrollEventThrottle={16}
        contentInsetAdjustmentBehavior="never"
        refreshControl={refreshControl}
        contentContainerStyle={[styles.contenido, { paddingTop: conSello ? altura : altura + 8, paddingBottom: zona.bottom + 110 + extraAbajo }]}
      >
        {conSello ? (
          <Animated.View style={[styles.cabeza, { opacity: tituloGrande }]}>
            <Text accessibilityRole="header" style={[styles.tituloGrande, { color: color.ink }]}>{titulo}</Text>
            {subtitulo ? <Text style={[styles.subtitulo, { color: color.muted }]}>{subtitulo}</Text> : null}
          </Animated.View>
        ) : subtitulo ? (
          <Text style={[styles.subtituloCentrada, { color: color.muted }]}>{subtitulo}</Text>
        ) : null}
        {children}
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  barra: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 10 },
  velo: { position: "absolute", top: 0, left: 0, right: 0 },
  fila: { height: FILA, flexDirection: "row", alignItems: "center", paddingHorizontal: 16 },
  lado: { minWidth: 44, height: FILA, justifyContent: "center", flexDirection: "row", alignItems: "center" },
  derecha: { justifyContent: "flex-end", gap: 8, marginLeft: "auto" },
  // Centrado en la pantalla, con hueco para dos botones a la derecha (16 + 44 + 8 + 44): nunca los pisa.
  centro: { position: "absolute", left: 112, right: 112, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  sello: { flexDirection: "row", alignItems: "center", gap: 8 },
  separador: { width: 1, height: 14 },
  anio: { fontSize: 17, fontWeight: "600", letterSpacing: -0.2, fontVariant: ["tabular-nums"] },
  tituloPequeno: { position: "absolute", left: 0, right: 0, textAlign: "center", fontSize: 17, lineHeight: 22, fontWeight: "600" },
  contenido: { paddingHorizontal: 16, gap: 16 },
  cabeza: { marginTop: 4 },
  tituloGrande: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: -0.68 },
  subtitulo: { marginTop: 2, fontSize: 15, lineHeight: 20 },
  subtituloCentrada: { fontSize: 15, lineHeight: 20, marginBottom: -4 },
});
