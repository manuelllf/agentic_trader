import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import type { PasoComprobacion } from "../modelo/propuesta";

const CLAVES_PASO: Record<PasoComprobacion["tipo"], string> = {
  leyendo: "app_crear_paso_leyendo",
  empresas: "app_crear_paso_empresas",
  reglas: "app_crear_paso_reglas",
  repasando: "app_crear_paso_repasando",
  contando: "app_crear_paso_contando",
};

type Props = {
  pasos: PasoComprobacion[];
  indiceActivo: number;
  itemsVisibles: number;
};

/** Lista progresiva de pasos de comprobación al proponer reglas (maqueta `.pa`). */
export function PasosComprobacion({ pasos, indiceActivo, itemsVisibles }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const visibles = pasos.slice(0, indiceActivo + 1);

  return (
    <View style={styles.lista}>
      {visibles.map((paso, idx) => {
        const hecho = idx < indiceActivo;
        const chips = paso.items.slice(0, hecho ? paso.items.length : itemsVisibles);
        return (
          <View key={`${paso.tipo}-${idx}`} accessibilityRole="text" style={styles.fila}>
            {hecho ? (
              <View style={[styles.circulo, { backgroundColor: color.btn }]}>
                <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={color.btnInk} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="m5 12.5 4.5 4.5L19 7.5" />
                </Svg>
              </View>
            ) : (
              <IndicadorGiro borde={color.line2} acento={color.accent} />
            )}
            <View style={styles.cuerpo}>
              <Text style={[styles.titulo, { color: hecho ? color.muted : color.ink }]}>
                {t(CLAVES_PASO[paso.tipo])}
              </Text>
              {chips.length > 0 ? (
                <View style={styles.chips}>
                  {chips.map((nombre, j) => (
                    <Text key={`${nombre}-${j}`} style={[styles.chip, { color: color.accent }]}>
                      {nombre}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function IndicadorGiro({ borde, acento }: { borde: string; acento: string }) {
  const [giro] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(giro, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }),
    );
    anim.start();
    return () => anim.stop();
  }, [giro]);
  const rotacion = giro.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <View style={[styles.circulo, { borderWidth: 2.5, borderColor: borde }]}>
      <Animated.View
        style={[
          styles.arco,
          { borderTopColor: acento, transform: [{ rotate: rotacion }] },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  lista: { marginTop: 14 },
  fila: { flexDirection: "row", gap: 12, paddingVertical: 10, alignItems: "flex-start" },
  circulo: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", position: "relative" },
  arco: { position: "absolute", inset: -2.5, borderRadius: 14, borderWidth: 2.5, borderColor: "transparent" },
  cuerpo: { flex: 1, gap: 2 },
  titulo: { fontSize: 17, lineHeight: 28, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 2 },
  chip: { fontSize: 16, lineHeight: 23, fontWeight: "600" },
});
