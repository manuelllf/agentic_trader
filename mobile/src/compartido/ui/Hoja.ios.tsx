import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { BottomSheet, Group, Host, RNHostView } from "@expo/ui/swift-ui";
import { presentationDetents, presentationDragIndicator } from "@expo/ui/swift-ui/modifiers";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import type { PropsHoja } from "@/compartido/ui/Hoja";

export type { PropsHoja };

/**
 * Hoja nativa de iOS (`UISheetPresentationController` vía `@expo/ui` `BottomSheet` + `RNHostView`):
 * detents, asa y cristal del sistema en iOS 26+ (y fondo de hoja del sistema en iOS < 26).
 */
export function Hoja({ visible, titulo, accion, onCerrar, pie, children }: PropsHoja) {
  const t = useTranslations();
  const { color, esquema } = useTema();
  const zona = useSafeAreaInsets();
  const pieAbajo = Math.max(16, zona.bottom + 4);

  return (
    <Host
      colorScheme={esquema === "oscuro" ? "dark" : "light"}
      seedColor={color.accent}
      style={styles.ancla}
    >
      <BottomSheet
        isPresented={visible}
        onIsPresentedChange={(abierta) => {
          if (!abierta) onCerrar();
        }}
      >
        <Group
          modifiers={[
            presentationDetents([{ fraction: 0.65 }, "large"]),
            presentationDragIndicator("visible"),
          ]}
        >
          <RNHostView>
            <View style={styles.hoja}>
              <View style={styles.cabecera}>
                <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
                  {titulo}
                </Text>
                <Pressable accessibilityRole="button" onPress={onCerrar} hitSlop={8} style={styles.botonAccion}>
                  <Text style={[styles.accionTexto, { color: color.accent }]}>{accion ?? t("builder_listo")}</Text>
                </Pressable>
              </View>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                automaticallyAdjustKeyboardInsets
                showsVerticalScrollIndicator={false}
                style={styles.scroll}
                contentContainerStyle={[styles.contenido, !pie && { paddingBottom: pieAbajo }]}
              >
                {children}
              </ScrollView>
              {pie ? (
                <View style={[styles.pie, { borderTopColor: color.line, paddingBottom: pieAbajo }]}>{pie}</View>
              ) : null}
            </View>
          </RNHostView>
        </Group>
      </BottomSheet>
    </Host>
  );
}

const styles = StyleSheet.create({
  ancla: { position: "absolute", width: 0, height: 0 },
  hoja: { flex: 1 },
  cabecera: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 8,
    minHeight: 48,
  },
  titulo: { fontSize: 19, lineHeight: 24, fontWeight: "700", flex: 1 },
  botonAccion: { minHeight: 44, justifyContent: "center", paddingLeft: 8 },
  accionTexto: { fontSize: 16, fontWeight: "600" },
  scroll: { flex: 1 },
  contenido: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 14 },
  pie: { paddingHorizontal: 20, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
