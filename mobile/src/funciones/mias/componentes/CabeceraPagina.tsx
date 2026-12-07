import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Escudo } from "@/compartido/ui/Escudo";
import type { EscudoValor } from "@/compartido/ui/escudoDatos";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";
import { MenuPuntos } from "@/compartido/ui/MenuPuntos";

type Props = {
  nombre: string;
  subtitulo: string;
  escudo: EscudoValor;
  alPulsarTitulo: () => void;
  acciones: AccionHoja[];
};

/** Cabecera de cada página de estrategia: escudo de 54, título, subtítulo y menú de tres puntos. */
export function CabeceraPagina({ nombre, subtitulo, escudo, alPulsarTitulo, acciones }: Props) {
  const { color } = useTema();
  const t = useTranslations();

  return (
    <View style={styles.top}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${nombre}, ${subtitulo}`}
        onPress={alPulsarTitulo}
        style={({ pressed }) => [styles.izquierda, pressed && styles.pulsado]}
      >
        <Escudo nombre={nombre} valor={escudo} tamano={54} baldosa />
        <View style={styles.textos}>
          <Text numberOfLines={2} style={[styles.nombre, { color: color.ink }]}>
            {nombre}
          </Text>
          <Text numberOfLines={1} style={[styles.subtitulo, { color: color.muted }]}>
            {subtitulo}
          </Text>
        </View>
      </Pressable>
      <View style={styles.menu}>
        <MenuPuntos etiqueta={t("app_mias_menu_abrir", { nombre })} acciones={acciones} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  izquierda: { flex: 1, flexDirection: "row", alignItems: "center", gap: 14, minHeight: 54 },
  textos: { flex: 1, gap: 1 },
  nombre: { fontSize: 24, lineHeight: 28, fontWeight: "700", letterSpacing: -0.36 },
  subtitulo: { fontSize: 15, lineHeight: 20 },
  menu: { marginRight: -8 },
  pulsado: { opacity: 0.7 },
});
