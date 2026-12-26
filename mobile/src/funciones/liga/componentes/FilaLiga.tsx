import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";
import type { Tono } from "@/compartido/ui/Pildora";

const ANDROID = Platform.OS === "android";

type PropsCabecera = {
  izquierda: string;
  derecha: string;
  alPulsarDerecha?: () => void;
};

/** Cabecera de lista de la maqueta (`.sec`): nota gris a la izquierda y métrica tocable en petróleo. */
export function CabeceraRanking({ izquierda, derecha, alPulsarDerecha }: PropsCabecera) {
  const { color } = useTema();
  return (
    <View style={styles.cab}>
      <Text numberOfLines={1} style={[styles.cabIzq, { color: color.muted }]}>
        {izquierda}
      </Text>
      {alPulsarDerecha ? (
        <Pressable
          accessibilityRole="button"
          onPress={alPulsarDerecha}
          hitSlop={8}
          style={({ pressed }) => [styles.cabBoton, !ANDROID && pressed && styles.pulsado]}
        >
          <Text style={[styles.cabDer, { color: color.accent }]}>{derecha}</Text>
        </Pressable>
      ) : (
        <Text style={[styles.cabDer, { color: color.muted }]}>{derecha}</Text>
      )}
    </View>
  );
}

type PropsFila = {
  sinBorde?: boolean;
  posicion: number;
  /** Primero único por encima de cero: el único caso que va dorado. */
  primero?: boolean;
  escudo: ReactNode;
  nombre: string;
  subtitulo?: string;
  grafica?: ReactNode;
  pildora: { texto: string; tono: Tono };
  alPulsar?: () => void;
  alPulsarPildora?: () => void;
  tuya?: boolean;
};

/** Fila de ranking calcada a `.f` / `.f.tuya` de la maqueta: posición, escudo 34, nombre, minigráfica y pastilla. */
export function FilaLiga({
  sinBorde = false,
  posicion,
  primero = false,
  escudo,
  nombre,
  subtitulo,
  grafica,
  pildora,
  alPulsar,
  alPulsarPildora,
  tuya = false,
}: PropsFila) {
  const { color } = useTema();
  const fondoPildora =
    pildora.tono === "bien" ? color.pillGood : pildora.tono === "mal" ? color.pillBad : color.surface2;
  const tintaPildora = pildora.tono === "neutro" ? color.ink : color.pillInk;
  const ripple = ANDROID ? { color: color.accentBg, borderless: false } : undefined;

  return (
    <View
      style={[
        styles.fila,
        !sinBorde && !tuya && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
        tuya && [styles.tuya, { backgroundColor: color.accentBg }],
      ]}
    >
      <Pressable
        accessibilityRole={alPulsar ? "button" : undefined}
        disabled={!alPulsar}
        onPress={alPulsar}
        android_ripple={alPulsar ? ripple : undefined}
        style={({ pressed }) => [styles.cuerpo, !ANDROID && pressed && Boolean(alPulsar) && styles.pulsado]}
      >
        <Text style={[styles.posicion, { color: primero ? color.brass : color.muted }]}>
          {posicion}
        </Text>
        {escudo}
        <View style={styles.textos}>
          <Text numberOfLines={2} style={[styles.nombre, { color: color.ink }]}>
            {nombre}
          </Text>
          {subtitulo ? (
            <Text numberOfLines={1} style={[styles.subtitulo, { color: color.muted }]}>
              {subtitulo}
            </Text>
          ) : null}
        </View>
        {grafica}
      </Pressable>
      <Pressable
        accessibilityRole={alPulsarPildora ? "button" : undefined}
        disabled={!alPulsarPildora}
        onPress={alPulsarPildora}
        hitSlop={6}
        style={({ pressed }) => [
          styles.pildora,
          { backgroundColor: fondoPildora },
          !ANDROID && pressed && Boolean(alPulsarPildora) && styles.pulsado,
        ]}
      >
        <Text style={[styles.pildoraTexto, { color: tintaPildora }]}>{pildora.texto}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cab: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 4 },
  cabIzq: { flex: 1, fontSize: 13, lineHeight: 18 },
  cabBoton: { minHeight: 32, justifyContent: "center" },
  cabDer: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  tuya: { marginHorizontal: -10, marginVertical: 2, paddingHorizontal: 10, borderRadius: 14 },
  cuerpo: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46, minWidth: 0 },
  posicion: { width: 20, textAlign: "right", fontSize: 15, lineHeight: 20, fontWeight: "600", fontVariant: ["tabular-nums"] },
  textos: { flex: 1, minWidth: 0 },
  nombre: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  subtitulo: { fontSize: 15, lineHeight: 20 },
  pildora: { minWidth: 68, height: 34, borderRadius: 9, paddingHorizontal: 9, alignItems: "center", justifyContent: "center" },
  pildoraTexto: { fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
  pulsado: { opacity: 0.7 },
});
