import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Marca } from "./Marca";

type Props = { anio: number; alAvisos?: () => void; avisosSinLeer?: number };

/** Cabecera de las pestañas principales: marca centrada con el año, y la campana de avisos a la derecha. */
export function CabeceraMarca({ anio, alAvisos, avisosSinLeer = 0 }: Props) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  return (
    <View style={styles.caja}>
      <View style={styles.lado} />
      <View style={styles.centro}>
        <Marca alto={24} />
        <Text style={{ color: color.muted, fontSize: medidas.infoSize, marginLeft: 8 }}>| {anio}</Text>
      </View>
      <View style={styles.lado}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={avisosSinLeer > 0 ? t("app_avisos_sin_leer", { count: avisosSinLeer }) : t("app_avisos")}
          onPress={alAvisos}
          hitSlop={8}
          style={[styles.campana, { backgroundColor: color.surface }]}
        >
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" fill="none" stroke={color.ink} strokeWidth={1.8} strokeLinejoin="round" />
            <Path d="M10 20a2 2 0 0 0 4 0" fill="none" stroke={color.ink} strokeWidth={1.8} strokeLinecap="round" />
          </Svg>
          {avisosSinLeer > 0 && <View style={[styles.punto, { backgroundColor: color.accent }]} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  lado: { width: 44, alignItems: "flex-end" },
  centro: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  campana: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  punto: { position: "absolute", top: 10, right: 10, width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: "transparent" },
});
