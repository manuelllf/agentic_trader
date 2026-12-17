import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";
import { Pildora, type Tono } from "@/compartido/ui/Pildora";

type PropsCabecera = {
  izquierda: string;
  derecha: string;
  /** Tocar el dato de la derecha cambia lo que mide la columna (rentabilidad o diferencia frente al S&P). */
  alPulsarDerecha?: () => void;
};

/** Cabecera de una lista de ranking (maqueta `.lv-lista-cab`): qué mide la columna de píldoras. */
export function CabeceraLista({ izquierda, derecha, alPulsarDerecha }: PropsCabecera) {
  const { color } = useTema();
  const dato = <Text style={[styles.cabTexto, styles.cabDerecha, { color: alPulsarDerecha ? color.ink2 : color.muted, fontWeight: alPulsarDerecha ? "600" : "400" }]}>{derecha}</Text>;
  return (
    <View style={styles.cab}>
      <Text numberOfLines={1} style={[styles.cabTexto, { color: color.muted, flex: 1 }]}>{izquierda}</Text>
      {alPulsarDerecha ? <Pressable accessibilityRole="button" onPress={alPulsarDerecha} hitSlop={8}>{dato}</Pressable> : dato}
    </View>
  );
}

type PropsFila = {
  primera: boolean;
  posicion: number;
  escudo: ReactNode;
  nombre: string;
  subtitulo?: string;
  grafica?: ReactNode;
  pildora: { texto: string; tono: Tono };
  alPulsar?: () => void;
  /** Si se pasa, tocar la píldora cicla la métrica sin abrir la ficha. */
  alPulsarPildora?: () => void;
  /** La fila de tu estrategia: enmarcada en acento (maqueta `.lv-fila.tuya`). */
  tuya?: boolean;
};

/** Fila de ranking (maqueta `.lv-fila`): a sangre, sin caja, con separador que arranca tras el escudo. */
export function FilaRanking({ primera, posicion, escudo, nombre, subtitulo, grafica, pildora, alPulsar, alPulsarPildora, tuya = false }: PropsFila) {
  const { color } = useTema();
  return (
    <Pressable
      accessibilityRole={alPulsar ? "button" : undefined}
      disabled={!alPulsar}
      onPress={alPulsar}
      style={({ pressed }) => [
        styles.fila,
        tuya && [styles.tuya, { borderColor: color.accent, backgroundColor: color.accentBg }],
        pressed && !tuya && { backgroundColor: color.surface2 },
      ]}
    >
      {!primera && !tuya && <View style={[styles.separador, { backgroundColor: color.line }]} />}
      <Text style={[styles.posicion, { color: posicion === 1 ? color.brass : color.muted }]}>{posicion}</Text>
      {escudo}
      <View style={styles.nombre}>
        <Text numberOfLines={1} style={[styles.nombreTexto, { color: tuya ? color.accent : color.ink }]}>{nombre}</Text>
        {subtitulo ? <Text numberOfLines={1} style={[styles.nombreSub, { color: color.muted }]}>{subtitulo}</Text> : null}
      </View>
      {grafica}
      {alPulsarPildora ? (
        <Pressable accessibilityRole="button" onPress={alPulsarPildora} hitSlop={6}>
          <Pildora texto={pildora.texto} tono={pildora.tono} solida />
        </Pressable>
      ) : (
        <Pildora texto={pildora.texto} tono={pildora.tono} solida />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cab: { flexDirection: "row", alignItems: "baseline", gap: 12, marginTop: 8, marginBottom: 6 },
  cabTexto: { fontSize: 13, lineHeight: 18 },
  cabDerecha: { minWidth: 74, textAlign: "center" },
  fila: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 64, paddingVertical: 8, paddingHorizontal: 16, marginHorizontal: -16 },
  tuya: { marginHorizontal: -8, marginVertical: 4, paddingHorizontal: 8, borderWidth: 1, borderRadius: 12 },
  separador: { position: "absolute", top: 0, left: 80, right: 0, height: 1 },
  posicion: { width: 22, textAlign: "right", fontSize: 15, lineHeight: 22, fontWeight: "600", fontVariant: ["tabular-nums"] },
  nombre: { flex: 1, minWidth: 0 },
  nombreTexto: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  nombreSub: { fontSize: 15, lineHeight: 20 },
});
