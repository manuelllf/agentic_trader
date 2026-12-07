import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Hoja } from "@/compartido/ui/Hoja";

const PUNTOS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

type Props = {
  visible: boolean;
  alCerrar: () => void;
};

/** Hoja de ayuda de Crear y del Estudio (maqueta HOJ.ayuda). */
export function HojaAyudaEstudio({ visible, alCerrar }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();

  return (
    <Hoja visible={visible} titulo={t("app_crear_ayuda_titulo")} onCerrar={alCerrar}>
      <View style={styles.lista}>
        {PUNTOS.map((n) => (
          <View key={n} style={styles.bloque}>
            <Text style={[styles.titulo, { color: color.ink }]}>{t(`app_crear_ayuda_${n}_t`)}</Text>
            <Text style={[styles.texto, { color: color.ink2 }]}>{t(`app_crear_ayuda_${n}_d`)}</Text>
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            alCerrar();
            router.push("/paginas/aprender/crear-estrategia");
          }}
          style={({ pressed }) => [styles.enlace, pressed && { opacity: 0.7 }]}
        >
          <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("app_crear_ayuda_guia")}</Text>
        </Pressable>
      </View>
    </Hoja>
  );
}

const styles = StyleSheet.create({
  lista: { gap: 14 },
  bloque: { gap: 2 },
  titulo: { fontSize: 18, lineHeight: 23, fontWeight: "700" },
  texto: { fontSize: 17, lineHeight: 25 },
  enlace: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
});
