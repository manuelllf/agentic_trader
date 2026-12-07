import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Hoja } from "@/compartido/ui/Hoja";
import { Lista } from "@/compartido/ui/Lista";

type PasoAyuda = 0 | 1 | 2 | 3 | 4;

const CLAVES: Record<PasoAyuda, {
  titulo: string;
  lead: string;
  filas: [string, string][];
}> = {
  0: {
    titulo: "builder_ayuda_0_t",
    lead: "builder_ayuda_0_lead",
    filas: [
      ["builder_ayuda_0_r1_t", "builder_ayuda_0_r1_d"],
      ["builder_ayuda_0_r2_t", "builder_ayuda_0_r2_d"],
      ["builder_ayuda_0_r3_t", "builder_ayuda_0_r3_d"],
    ],
  },
  1: {
    titulo: "builder_ayuda_1_t",
    lead: "builder_ayuda_1_lead",
    filas: [
      ["builder_ayuda_1_r1_t", "builder_ayuda_1_r1_d"],
      ["builder_ayuda_1_r2_t", "builder_ayuda_1_r2_d"],
      ["builder_ayuda_1_r3_t", "builder_ayuda_1_r3_d"],
    ],
  },
  2: {
    titulo: "builder_ayuda_2_t",
    lead: "builder_ayuda_2_lead",
    filas: [
      ["builder_ayuda_2_r1_t", "builder_ayuda_2_r1_d"],
      ["builder_ayuda_2_r2_t", "builder_ayuda_2_r2_d"],
      ["builder_ayuda_2_r3_t", "builder_ayuda_2_r3_d"],
    ],
  },
  3: {
    titulo: "builder_ayuda_3_t",
    lead: "builder_ayuda_3_lead",
    filas: [
      ["builder_ayuda_3_r1_t", "builder_ayuda_3_r1_d"],
      ["builder_ayuda_3_r2_t", "builder_ayuda_3_r2_d"],
      ["builder_ayuda_3_r3_t", "builder_ayuda_3_r3_d"],
    ],
  },
  4: {
    titulo: "builder_ayuda_4_t",
    lead: "builder_ayuda_4_lead",
    filas: [
      ["builder_ayuda_4_r1_t", "builder_ayuda_4_r1_d"],
      ["builder_ayuda_4_r2_t", "builder_ayuda_4_r2_d"],
      ["builder_ayuda_4_r3_t", "builder_ayuda_4_r3_d"],
    ],
  },
};

export function HojaAyudaPaso({
  paso,
  visible,
  onCerrar,
}: {
  paso: number;
  visible: boolean;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const clavePaso = (paso >= 0 && paso <= 4 ? paso : 0) as PasoAyuda;
  const info = CLAVES[clavePaso];

  return (
    <Hoja visible={visible} titulo={t(info.titulo)} onCerrar={onCerrar}>
      <Text style={{ color: color.muted, fontSize: 14, lineHeight: 20 }}>{t(info.lead)}</Text>
      <Lista>
        {info.filas.map(([tk, dk], idx) => (
          <View
            key={tk}
            style={[
              styles.fila,
              idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
            ]}
          >
            <Text style={{ color: color.ink, fontSize: 15, fontWeight: "600", lineHeight: 20 }}>{t(tk)}</Text>
            <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{t(dk)}</Text>
          </View>
        ))}
      </Lista>
      <Lista>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onCerrar();
            router.push("/paginas/aprender/crear-estrategia");
          }}
          style={({ pressed }) => [styles.enlace, pressed && { opacity: 0.65 }]}
        >
          <Text style={{ color: color.accent, fontSize: 15, fontWeight: "600" }}>{t("builder_ayuda_aprender")}</Text>
          <Svg width={8} height={14} viewBox="0 0 8 14" fill="none" stroke={color.accent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="m1 1 6 6-6 6" />
          </Svg>
        </Pressable>
      </Lista>
    </Hoja>
  );
}

const styles = StyleSheet.create({
  fila: { paddingVertical: 12, paddingHorizontal: 14, gap: 3 },
  enlace: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 46,
    paddingHorizontal: 14,
  },
});
