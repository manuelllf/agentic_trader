import { useId } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { Marca } from "@/compartido/ui/Marca";

const ANDROID = Platform.OS === "android";
const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

// Trazos decorativos inspirados en la curva de R40, sin cifras ni datos inventados.
const CURVA_PRINCIPAL =
  "M0 44 C32 76 52 152 72 154 C92 156 108 124 128 118 C148 112 162 72 184 64 C206 56 226 42 242 48 C258 54 264 78 278 70 C292 62 302 36 320 40 C338 44 352 54 370 46 L382 28";
const CURVA_AREA = `${CURVA_PRINCIPAL} L382 200 L0 200 Z`;
const CURVA_REFERENCIA =
  "M0 58 C34 94 56 146 78 144 C100 142 126 112 156 82 C186 58 214 64 246 66 C278 68 294 82 324 72 C354 62 366 64 382 62";

/** Bienvenida (R40): halo, Omitir flotante, logotipo, curva decorativa sin cifras y acciones. */
export function PantallaBienvenida() {
  const t = useTranslations();
  const router = useRouter();
  const [, setVista] = usePreferencia<"si" | "no">("bienvenida.vista", "no", ["si", "no"]);
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  const gradId = `bv-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const salir = (destino: string, empujar = false) => {
    hapticaSeleccion();
    setVista("si");
    if (empujar) router.push(destino as never);
    else router.replace(destino as never);
  };

  const omitir = VIDRIO ? (
    <GlassView style={styles.omitirVidrio} glassEffectStyle="regular" isInteractive>
      <Pressable accessibilityRole="button" onPress={() => salir("/liga")} style={styles.omitirInterior}>
        <Text style={[styles.omitirTexto, { color: color.accent }]}>{t("app_cuenta_omitir")}</Text>
      </Pressable>
    </GlassView>
  ) : (
    <Pressable
      accessibilityRole="button"
      onPress={() => salir("/liga")}
      android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
      style={({ pressed }) => [styles.omitir, { backgroundColor: color.surface2, opacity: !ANDROID && pressed ? 0.7 : 1 }]}
    >
      <Text style={[styles.omitirTexto, { color: color.accent }]}>{t("app_cuenta_omitir")}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <View style={[styles.cabecera, { paddingTop: zona.top + 8 }]}>
        <View style={styles.hueco} />
        {omitir}
      </View>

      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.contenido, { paddingBottom: Math.max(28, zona.bottom + 18) }]}
      >
        <View style={styles.marca}>
          <Marca alto={24} />
        </View>

        <View style={styles.curvaCaja} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width="100%" height={200} viewBox="0 0 390 200" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color.accent} stopOpacity={0.42} />
                <Stop offset="1" stopColor={color.accent} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path d={CURVA_AREA} fill={`url(#${gradId})`} />
            <Path
              d={CURVA_REFERENCIA}
              fill="none"
              stroke={color.muted}
              strokeWidth={1.6}
              strokeDasharray="2 5"
              strokeLinecap="round"
            />
            <Path
              d={CURVA_PRINCIPAL}
              fill="none"
              stroke={color.ink}
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Circle cx={382} cy={28} r={5} fill={color.ink} />
          </Svg>
        </View>

        <View style={styles.pie}>
          <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
            {t("app_cuenta_bienvenida_titulo")}
          </Text>
          <Text style={[styles.subtitulo, { color: color.ink2 }]}>
            {t("app_cuenta_bienvenida_subtitulo")}
          </Text>

          <View style={styles.botones}>
            <Boton texto={t("app_bienvenida_empezar")} onPress={() => salir("/(acceso)/registrar", true)} />
            <Boton neutro texto={t("app_bienvenida_ya_tengo")} onPress={() => salir("/(acceso)/entrar", true)} />
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => salir("/liga")}
              style={({ pressed }) => [styles.enlace, !ANDROID && pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("app_cuenta_bienvenida_mirar")}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  cabecera: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8 },
  hueco: { width: 44, height: 40 },
  omitirVidrio: { height: 40, borderRadius: 20 },
  omitirInterior: { flex: 1, paddingHorizontal: 15, alignItems: "center", justifyContent: "center" },
  omitir: { height: 40, paddingHorizontal: 15, borderRadius: 20, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  omitirTexto: { fontSize: 15, fontWeight: "600" },
  contenido: { flexGrow: 1, paddingHorizontal: 24, justifyContent: "space-between" },
  marca: { paddingTop: 4 },
  curvaCaja: { flex: 1, justifyContent: "center", minHeight: 200, marginHorizontal: -24, marginVertical: 12 },
  pie: { gap: 10 },
  titulo: { fontSize: 34, lineHeight: 38, fontWeight: "700", letterSpacing: -0.68 },
  subtitulo: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  botones: { gap: 10, marginTop: 10 },
  enlace: { minHeight: 40, alignItems: "center", justifyContent: "center" },
  enlaceTexto: { fontSize: 15, fontWeight: "600", textAlign: "center" },
});
