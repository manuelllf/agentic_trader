import { useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useTema } from "@/compartido/tema/useTema";

/** Copia al portapapeles y recuerda el gesto para pintar «Copiada ✓», como la web. */
export function useCopiar() {
  const [copiado, setCopiado] = useState(false);
  const copiar = async (texto: string) => {
    try {
      await Clipboard.setStringAsync(texto);
    } catch {
      // Sin portapapeles disponible se marca igual, como en la web.
    }
    setCopiado(true);
  };
  return { copiado, copiar, reiniciar: () => setCopiado(false) };
}

/** Dirección visible con su acción de copiar a la derecha (maqueta `.dir`). */
export function BotonCopiarDireccion({
  valor,
  etiquetaCopiar,
  etiquetaCopiado,
  copiado,
  alCopiar,
}: {
  valor: string;
  etiquetaCopiar: string;
  etiquetaCopiado: string;
  copiado: boolean;
  alCopiar: () => void;
}) {
  const { color } = useTema();
  const ANDROID = Platform.OS === "android";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={alCopiar}
      android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
      style={({ pressed }) => [
        styles.dir,
        { backgroundColor: color.surface2 },
        !ANDROID && pressed && { opacity: 0.75 },
      ]}
    >
      <Text selectable style={[styles.codigo, { color: color.ink }]}>
        {valor}
      </Text>
      <Text style={[styles.accion, { color: color.accent }]}>{copiado ? `${etiquetaCopiado} ✓` : etiquetaCopiar}</Text>
    </Pressable>
  );
}

/** Cabecera gris de un grupo de permisos (maqueta `.cab`). */
export function CabeceraGrupo({ children }: { children: ReactNode }) {
  const { color } = useTema();
  return <Text style={[styles.cab, { color: color.muted }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  dir: {
    flexDirection: "row",
    width: "100%",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
    marginTop: 10,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: Platform.OS === "android" ? 16 : 14,
    overflow: "hidden",
  },
  codigo: { flex: 1, fontSize: 13, lineHeight: 18, fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" },
  accion: { fontSize: 15, lineHeight: 20, fontWeight: "600", flexShrink: 0 },
  cab: { fontSize: 13, lineHeight: 18, marginTop: 18, marginHorizontal: 14, marginBottom: 6 },
  grupo: { marginTop: 20 },
});

/** Separa los grupos de las pantallas de asistentes entre sí. */
export function EspacioGrupo({ children }: { children: ReactNode }) {
  return <View style={styles.grupo}>{children}</View>;
}
