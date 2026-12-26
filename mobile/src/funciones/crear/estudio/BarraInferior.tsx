import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { cifra, type Idioma } from "../modelo/receta";

const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

type Props = {
  entran: number;
  cumplen: number | null;
  fallo?: boolean;
  textoBoton: string;
  deshabilitado: boolean;
  alAbrirCartera: () => void;
  alPulsarBoton: () => void;
};

/** Barra inferior única del Estudio: «N de M, Tu cartera hoy» + acción principal (maqueta `.dock`). */
export function BarraInferior({ entran, cumplen, fallo = false, textoBoton, deshabilitado, alAbrirCartera, alPulsarBoton }: Props) {
  const t = useTranslations();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const zona = useSafeAreaInsets();

  const interior = (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("app_crear_dock_sub")}
        onPress={alAbrirCartera}
        style={({ pressed }) => [styles.resumen, pressed && { opacity: 0.7 }]}
      >
        {cumplen !== null ? (
          <Text style={[styles.cifra, { color: color.ink }]}>
            {t("app_crear_dock_de", { entran, cumplen: cifra(cumplen, idioma) })}
          </Text>
        ) : fallo ? (
          <Text style={[styles.cifra, { color: color.bad }]}>{t("app_error_generico")}</Text>
        ) : (
          <Esqueleto alto={20} ancho={72} />
        )}
        <Text style={[styles.sub, { color: color.muted }]}>{t("app_crear_dock_sub")}</Text>
      </Pressable>
      <View style={[styles.botonCaja, textoBoton.length > 11 && styles.botonAncho]}>
        <Boton pastilla texto={textoBoton} onPress={alPulsarBoton} deshabilitado={deshabilitado} />
      </View>
    </>
  );

  if (VIDRIO) {
    return (
      <GlassView style={[styles.dock, { bottom: Math.max(12, zona.bottom + 6) }]} glassEffectStyle="regular" isInteractive>
        {interior}
      </GlassView>
    );
  }

  return (
    <View
      style={[
        styles.dock,
        {
          bottom: Math.max(12, zona.bottom + 6),
          backgroundColor: color.surface2,
          elevation: Platform.OS === "android" ? 4 : 0,
        },
      ]}
    >
      {interior}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: "absolute",
    left: 12,
    right: 12,
    height: 66,
    borderRadius: 33,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 7,
    paddingRight: 7,
    paddingLeft: 20,
  },
  resumen: { flex: 1, minHeight: 44, justifyContent: "center" },
  cifra: { fontSize: 16, lineHeight: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  sub: { fontSize: 13, lineHeight: 17 },
  botonCaja: { minWidth: 132 },
  botonAncho: { minWidth: 186 },
});
