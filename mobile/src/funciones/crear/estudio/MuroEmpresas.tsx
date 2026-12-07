import { useEffect, useId, useRef } from "react";
import { AccessibilityInfo, LayoutAnimation, Platform, Pressable, StyleSheet, Text, UIManager, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";
import type { EmpresaElegida, EmpresaMuro } from "../modelo/tipos";

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Props = {
  conocidas?: EmpresaMuro[];
  elegidas: EmpresaElegida[];
  alTocar: (empresa: EmpresaMuro) => void;
};

/** Muro de empresas conocidas que se recolocan con animación al cambiar reglas (maqueta `.muro`). */
export function MuroEmpresas({ conocidas, elegidas, alTocar }: Props) {
  const { color } = useTema();
  const gradId = `muro-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const reduceMotion = useRef(false);

  const lista: EmpresaMuro[] = conocidas && conocidas.length > 0
    ? conocidas
    : elegidas.map((e) => ({ ticker: e.ticker, nombre: e.corto ?? e.nombre ?? e.ticker, estado: "entra" }));

  const firma = lista.map((e) => `${e.ticker}:${e.estado}`).join(",");
  const firmaAnterior = useRef(firma);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      reduceMotion.current = v;
    });
  }, []);

  useEffect(() => {
    if (firma !== firmaAnterior.current) {
      firmaAnterior.current = firma;
      if (!reduceMotion.current) {
        LayoutAnimation.configureNext({
          duration: 380,
          update: { type: LayoutAnimation.Types.easeInEaseOut },
          create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
        });
      }
    }
  }, [firma]);

  return (
    <View style={styles.caja}>
      <View style={styles.flujo}>
        {lista.map((emp) => (
          <Pressable
            key={emp.ticker}
            accessibilityRole="button"
            accessibilityLabel={emp.nombre}
            onPress={() => alTocar(emp)}
            style={({ pressed }) => [styles.item, pressed && { opacity: 0.65 }]}
          >
            <Text
              style={[
                styles.nombre,
                emp.estado === "entra"
                  ? { color: color.accent, fontWeight: "700" }
                  : emp.estado === "cumple"
                    ? { color: color.ink2, fontWeight: "600" }
                    : { color: color.muted, fontWeight: "600", opacity: 0.45 },
              ]}
            >
              {emp.nombre}
            </Text>
          </Pressable>
        ))}
      </View>
      <View pointerEvents="none" style={styles.velo}>
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color.bg} stopOpacity={0} />
              <Stop offset="1" stopColor={color.bg} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${gradId})`} />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { height: 128, overflow: "hidden", marginTop: 6, position: "relative" },
  flujo: { flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 2 },
  item: { paddingVertical: 1 },
  nombre: { fontSize: 18, lineHeight: 26, letterSpacing: -0.18 },
  velo: { position: "absolute", left: 0, right: 0, bottom: 0, height: 42 },
});
