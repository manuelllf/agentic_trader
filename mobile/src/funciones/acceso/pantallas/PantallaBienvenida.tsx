import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path, Polyline } from "react-native-svg";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { Marca } from "@/compartido/ui/Marca";

const ANDROID = Platform.OS === "android";

type ClavePunto = "reglas" | "indice" | "ligas";

const PUNTOS: readonly { id: ClavePunto; clave: "app_bienvenida_paso1" | "app_bienvenida_paso2" | "app_bienvenida_paso3" }[] = [
  { id: "reglas", clave: "app_bienvenida_paso1" },
  { id: "indice", clave: "app_bienvenida_paso2" },
  { id: "ligas", clave: "app_bienvenida_paso3" },
];

function IconoPunto({ id, color }: { id: ClavePunto; color: string }) {
  if (id === "reglas") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Line x1={4} y1={6} x2={20} y2={6} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <Circle cx={9} cy={6} r={2.2} fill={color} />
        <Line x1={4} y1={12} x2={20} y2={12} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <Circle cx={15} cy={12} r={2.2} fill={color} />
        <Line x1={4} y1={18} x2={20} y2={18} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <Circle cx={11} cy={18} r={2.2} fill={color} />
      </Svg>
    );
  }
  if (id === "indice") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
        <Polyline points="3,17 9,11 13,15 21,7" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        <Polyline points="16,7 21,7 21,12" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path d="M6 9H4a2 2 0 0 1 0-4h2" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M18 9h2a2 2 0 0 0 0-4h-2" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M6 4h12v6a6 6 0 0 1-12 0V4Z" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M12 16v4" stroke={color} strokeWidth={2} strokeLinecap="round" />
      <Path d="M8 20h8" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

/** Bienvenida en una sola pantalla: propuesta directa sin carrusel ni muro de registro. */
export function PantallaBienvenida() {
  const t = useTranslations();
  const router = useRouter();
  const [, setVista] = usePreferencia<"si" | "no">("bienvenida.vista", "no", ["si", "no"]);
  const { color } = useTema();
  const zona = useSafeAreaInsets();

  const salir = (destino: string, empujar = false) => {
    hapticaSeleccion();
    setVista("si");
    if (empujar) router.push(destino as never);
    else router.replace(destino as never);
  };

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg, paddingTop: zona.top + 28, paddingBottom: zona.bottom + 18 }]}>
      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.contenido}
      >
        <View style={styles.cabecera}>
          <View style={styles.marca}>
            <Marca alto={22} />
          </View>
          <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
            {t("app_bienvenida_titulo")}
          </Text>
          <Text style={[styles.subtitulo, { color: color.ink2 }]}>
            {t("app_bienvenida_subtitulo")}
          </Text>
        </View>

        <View style={styles.puntos}>
          {PUNTOS.map(({ id, clave }) => (
            <View key={id} style={styles.punto}>
              <View style={[styles.icono, { backgroundColor: color.accentBg, borderRadius: ANDROID ? 14 : 11 }]}>
                <IconoPunto id={id} color={color.accent} />
              </View>
              <View style={styles.textoPunto}>
                <Text style={[styles.puntoTitulo, { color: color.ink }]}>{t(`${clave}_t`)}</Text>
                <Text style={[styles.puntoDesc, { color: color.ink2 }]}>{t(`${clave}_d`)}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={styles.pie}>
        <Text style={[styles.confianza, { color: color.muted }]}>{t("app_bienvenida_confianza")}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => salir("/liga")}
          style={({ pressed }) => [
            styles.primario,
            { backgroundColor: color.btn, borderRadius: ANDROID ? 26 : 14, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.primarioTexto, { color: color.btnInk }]}>{t("app_bienvenida_ver_liga")}</Text>
        </Pressable>
        <View style={styles.accesos}>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => salir("/(acceso)/registrar", true)}
            style={({ pressed }) => [styles.accesoBtn, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.accesoTexto, { color: color.accent }]}>{t("auth_crear_cuenta")}</Text>
          </Pressable>
          <Text style={[styles.sep, { color: color.muted }]}>·</Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => salir("/(acceso)/entrar", true)}
            style={({ pressed }) => [styles.accesoBtn, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.accesoTexto, { color: color.accent }]}>{t("app_bienvenida_ya_tengo")}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1, paddingHorizontal: 26 },
  contenido: { flexGrow: 1, paddingBottom: 24 },
  cabecera: { marginBottom: 40 },
  marca: { marginBottom: 22 },
  titulo: { fontSize: 32, fontWeight: "700", lineHeight: 37, letterSpacing: -0.75, marginBottom: 10 },
  subtitulo: { fontSize: 16, lineHeight: 23 },
  puntos: { gap: 26 },
  punto: { flexDirection: "row", alignItems: "flex-start", gap: 15 },
  icono: { width: 40, height: 40, alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1 },
  textoPunto: { flex: 1, gap: 3 },
  puntoTitulo: { fontSize: 15.5, fontWeight: "600", letterSpacing: -0.15 },
  puntoDesc: { fontSize: 14, lineHeight: 20 },
  pie: { paddingTop: 12, gap: 14 },
  confianza: { textAlign: "center", fontSize: 12.5 },
  primario: { minHeight: 52, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  primarioTexto: { fontSize: 16.5, fontWeight: "600" },
  accesos: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 40 },
  accesoBtn: { paddingVertical: 8, paddingHorizontal: 6 },
  accesoTexto: { fontSize: 14.5, fontWeight: "600" },
  sep: { fontSize: 14 },
});
