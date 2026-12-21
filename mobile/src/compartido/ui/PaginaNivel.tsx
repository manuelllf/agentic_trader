import { useId, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import {
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionCabecera } from "./accionCabecera";
import { AccionesAndroid, elementosBarraIos } from "./barraNativa";
import { HaloAmbiental } from "./HaloAmbiental";
import { Marca } from "./Marca";

// Cabecera de Android (maqueta): 8 arriba, fila de 44 y 8 abajo, bajo la zona segura.
const FILA = 44;
const ALTO_CABECERA = 8 + FILA + 8;
// A partir de este desplazamiento el título grande se ha ido y el título pequeño ocupa el sello.
const UMBRAL = 36;
// El velo de la cabecera en Android baja 28 px por debajo de ella y se desvanece.
const VELO = 28;

const IOS = Platform.OS === "ios";
const VIDRIO = IOS && isLiquidGlassAvailable();

type Props = {
  titulo: string;
  /** Línea gris bajo el título grande (p. ej. «Jornada 5 de 52»). */
  subtitulo?: string;
  /** Acciones declarativas de la barra: nativas en iOS y tonales M3 en Android. */
  acciones?: AccionCabecera[];
  /** Control de la izquierda (compatibilidad mientras migran las pantallas; en iOS el atrás es nativo). */
  izquierda?: ReactNode;
  /** Controles de la derecha (compatibilidad mientras migran las pantallas; `acciones` tiene prioridad). */
  derecha?: ReactNode;
  children: ReactNode;
  refreshControl?: ComponentProps<typeof ScrollView>["refreshControl"];
  /** Año del sello. Por defecto, el actual. */
  anio?: number;
  /** Cabecera con sello centrado y título grande (Liga); al bajar, el título ocupa el sitio del sello. */
  sello?: boolean;
  /** Aire extra al final para un accesorio flotante (p. ej. la barra del estudio). */
  extraAbajo?: number;
};

/**
 * Pantalla de primer nivel. En iOS usa la UINavigationBar nativa (transparente con scroll edge effect en iOS 26+)
 * y botones de `Stack.Toolbar`; en Android conserva la cabecera flotante con velo.
 */
export function PaginaNivel(props: Props) {
  return IOS ? <PaginaNivelIos {...props} /> : <PaginaNivelAndroid {...props} />;
}

function PaginaNivelIos({
  titulo,
  subtitulo,
  acciones,
  izquierda,
  derecha,
  children,
  refreshControl,
  anio,
  sello: conSello = false,
  extraAbajo = 0,
}: Props) {
  const { color } = useTema();
  const [bajado, setBajado] = useState(false);

  const alDesplazar = conSello
    ? (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        const abajo = e.nativeEvent.contentOffset.y > UMBRAL;
        if (abajo !== bajado) setBajado(abajo);
      }
    : undefined;

  const tieneAcciones = Boolean(acciones && acciones.length > 0);

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      <Stack.Header
        transparent={VIDRIO}
        style={
          VIDRIO
            ? { color: color.accent, shadowColor: "transparent" }
            : { color: color.accent, backgroundColor: color.bg, shadowColor: "transparent" }
        }
      />
      {conSello && !bajado ? (
        <Stack.Title asChild>
          <View style={styles.sello}>
            <Marca alto={17} />
            <View style={[styles.separador, { backgroundColor: color.line2 }]} />
            <Text style={[styles.anio, { color: color.brass }]}>{anio ?? new Date().getFullYear()}</Text>
          </View>
        </Stack.Title>
      ) : (
        <Stack.Title style={{ color: color.ink }}>{titulo}</Stack.Title>
      )}
      {izquierda ? (
        <Stack.Toolbar placement="left" asChild>
          <View style={styles.ladoLegado}>{izquierda}</View>
        </Stack.Toolbar>
      ) : null}
      {tieneAcciones ? (
        <Stack.Toolbar placement="right">{elementosBarraIos(acciones!, color)}</Stack.Toolbar>
      ) : derecha ? (
        <Stack.Toolbar placement="right" asChild>
          <View style={styles.derechaLegado}>{derecha}</View>
        </Stack.Toolbar>
      ) : null}

      <HaloAmbiental />
      {/* Rebote nativo en los bordes (iOS) y halo en Android, sin pelear con el refresco. */}
      <ScrollView
        bounces={true}
        overScrollMode="always"
        onScroll={alDesplazar}
        scrollEventThrottle={32}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={refreshControl}
        contentContainerStyle={[
          styles.contenido,
          { paddingTop: conSello ? 4 : 8, paddingBottom: 32 + extraAbajo },
        ]}
      >
        {conSello ? (
          <View style={styles.cabeza}>
            <Text accessibilityRole="header" style={[styles.tituloGrande, { color: color.ink }]}>
              {titulo}
            </Text>
            {subtitulo ? <Text style={[styles.subtitulo, { color: color.muted }]}>{subtitulo}</Text> : null}
          </View>
        ) : subtitulo ? (
          <Text style={[styles.subtituloCentrada, { color: color.muted }]}>{subtitulo}</Text>
        ) : null}
        {children}
      </ScrollView>
    </View>
  );
}

function PaginaNivelAndroid({
  titulo,
  subtitulo,
  acciones,
  izquierda,
  derecha,
  children,
  refreshControl,
  anio,
  sello: conSello = false,
  extraAbajo = 0,
}: Props) {
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  const veloId = `velo-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [y] = useState(() => new Animated.Value(0));

  const { velo, tituloPequeno, sello, tituloGrande, alDesplazar } = useMemo(
    () => ({
      velo: y.interpolate({ inputRange: conSello ? [UMBRAL - 8, UMBRAL] : [0, 12], outputRange: [0, 1], extrapolate: "clamp" }),
      tituloPequeno: conSello ? y.interpolate({ inputRange: [UMBRAL - 4, UMBRAL + 12], outputRange: [0, 1], extrapolate: "clamp" }) : 1,
      sello: y.interpolate({ inputRange: [UMBRAL - 4, UMBRAL + 12], outputRange: [1, 0], extrapolate: "clamp" }),
      tituloGrande: y.interpolate({ inputRange: [0, UMBRAL], outputRange: [1, 0], extrapolate: "clamp" }),
      alDesplazar: Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true }),
    }),
    [y, conSello],
  );

  const altura = zona.top + ALTO_CABECERA;
  const contenidoDerecha = acciones && acciones.length > 0 ? <AccionesAndroid acciones={acciones} /> : derecha;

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
          <View style={[styles.lado, styles.derecha]}>{contenidoDerecha}</View>
        </View>
      </View>
      <Animated.ScrollView
        bounces={true}
        overScrollMode="always"
        onScroll={alDesplazar}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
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
  ladoLegado: { flexDirection: "row", alignItems: "center" },
  derechaLegado: { flexDirection: "row", alignItems: "center", gap: 8 },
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
