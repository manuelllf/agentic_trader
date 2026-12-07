import { useEffect, useRef, type ReactNode } from "react";
import { ActionSheetIOS, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SFSymbol } from "expo-symbols";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

export type AccionHoja = {
  texto: string;
  destructiva?: boolean;
  onPress: () => void;
  /** Icono a la izquierda del texto en el menú flotante (maqueta `.pv-menu button svg`). Recibe el color. */
  icono?: (color: string) => ReactNode;
  /** Símbolo SF para el menú del sistema de iOS (`MenuPuntos`). */
  sf?: SFSymbol;
};

type Props = { visible: boolean; titulo?: string; descripcion?: string; acciones: AccionHoja[]; onCerrar: () => void };

const IOS = Platform.OS === "ios";

/** Hoja de acciones: `ActionSheetIOS` nativo en iOS y hoja tonal Material 3 Expressive en Android. */
export function HojaAcciones({ visible, titulo, descripcion, acciones, onCerrar }: Props) {
  const t = useTranslations();
  const { color, esquema } = useTema();
  const zona = useSafeAreaInsets();
  const accionesRef = useRef(acciones);
  const cerrarRef = useRef(onCerrar);

  useEffect(() => {
    accionesRef.current = acciones;
    cerrarRef.current = onCerrar;
  });

  useEffect(() => {
    if (!IOS || !visible) return;
    const lista = accionesRef.current;
    const opciones = [...lista.map((a) => a.texto), t("app_mias_menu_cancelar")];
    const destructivas = lista.reduce<number[]>((acc, a, i) => (a.destructiva ? [...acc, i] : acc), []);
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: titulo,
        message: descripcion,
        options: opciones,
        cancelButtonIndex: opciones.length - 1,
        destructiveButtonIndex: destructivas.length ? destructivas : undefined,
      },
      (indice) => {
        cerrarRef.current();
        const elegida = lista[indice];
        if (elegida) setTimeout(elegida.onPress, 0);
      },
    );
  }, [visible, titulo, descripcion, t]);

  if (IOS || !visible) return null;

  const fondoVelo = esquema === "oscuro" ? "rgba(0,0,0,0.55)" : "rgba(10,20,20,0.35)";
  const ejecutar = (fn: () => void) => {
    onCerrar();
    setTimeout(fn, 0);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCerrar}>
      <View style={styles.raiz}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("app_mias_menu_cancelar")}
          onPress={onCerrar}
          style={[StyleSheet.absoluteFill, { backgroundColor: fondoVelo }]}
        />
        <View style={[styles.hoja, { backgroundColor: color.surface, paddingBottom: Math.max(16, zona.bottom + 8) }]}>
          <View style={[styles.asa, { backgroundColor: color.line2 }]} />
          {titulo ? <Text style={[styles.titulo, { color: color.muted }]}>{titulo}</Text> : null}
          {descripcion ? <Text style={[styles.descripcion, { color: color.ink2 }]}>{descripcion}</Text> : null}
          <View style={styles.lista}>
            {acciones.map((a) => (
              <View key={a.texto} style={styles.filaMarco}>
                <Pressable
                  accessibilityRole="button"
                  android_ripple={{ color: color.accentBg, borderless: false }}
                  onPress={() => ejecutar(a.onPress)}
                  style={styles.accion}
                >
                  <Text style={{ color: a.destructiva ? color.bad : color.ink, fontSize: 17, fontWeight: "500" }}>
                    {a.texto}
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
          <View style={[styles.cancelarMarco, { backgroundColor: color.surface2 }]}>
            <Pressable
              accessibilityRole="button"
              android_ripple={{ color: color.accentBg, borderless: false }}
              onPress={onCerrar}
              style={styles.accion}
            >
              <Text style={{ color: color.ink, fontSize: 17, fontWeight: "600" }}>{t("app_mias_menu_cancelar")}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1, justifyContent: "flex-end" },
  hoja: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  asa: { alignSelf: "center", width: 36, height: 5, borderRadius: 3 },
  titulo: { fontSize: 14, textAlign: "center", paddingTop: 4 },
  descripcion: { fontSize: 15, lineHeight: 21, textAlign: "center", paddingHorizontal: 12, paddingBottom: 4 },
  lista: { gap: 2 },
  filaMarco: { borderRadius: 16, overflow: "hidden" },
  cancelarMarco: { marginTop: 4, borderRadius: 25, overflow: "hidden" },
  accion: { minHeight: 50, justifyContent: "center", alignItems: "center", paddingHorizontal: 16 },
});
