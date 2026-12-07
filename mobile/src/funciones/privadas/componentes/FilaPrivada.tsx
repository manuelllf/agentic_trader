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

/** Cabecera de lista de la maqueta (`.sec`): nota gris y métrica tocable en petróleo. */
export function CabeceraRankingPrivada({ izquierda, derecha, alPulsarDerecha }: PropsCabecera) {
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
  escudo: ReactNode;
  nombre: string;
  subtitulo?: string;
  grafica?: ReactNode;
  pildora: { texto: string; tono: Tono };
  alPulsar?: () => void;
  alPulsarPildora?: () => void;
  tuya?: boolean;
};

/** Fila de ranking en liga privada (`.f` / `.f.tuya`): posición, escudo 34, nombre, alias, minigráfica y pastilla. */
export function FilaRankingPrivada({
  sinBorde = false,
  posicion,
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
        <Text style={[styles.posicion, { color: posicion === 1 ? color.brass : color.muted }]}>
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

/** Fila con radio de la maqueta (`.f` + `.rad`), usada en «Qué se muestra» y «¿Con qué estrategia entras?». */
export function FilaRadio({
  texto,
  subtitulo,
  activo,
  primera = false,
  onPress,
}: {
  texto: string;
  subtitulo?: string;
  activo: boolean;
  primera?: boolean;
  onPress: () => void;
}) {
  const { color } = useTema();
  const ripple = ANDROID ? { color: color.accentBg, borderless: false } : undefined;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: activo }}
      onPress={onPress}
      android_ripple={ripple}
      style={({ pressed }) => [
        styles.radioFila,
        !primera && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
        !ANDROID && pressed && styles.pulsado,
      ]}
    >
      <View style={styles.textos}>
        <Text style={[styles.radioTexto, { color: color.ink }]}>{texto}</Text>
        {subtitulo ? (
          <Text style={[styles.subtitulo, { color: color.muted }]}>{subtitulo}</Text>
        ) : null}
      </View>
      <View
        style={[
          styles.radioCirculo,
          {
            borderColor: activo ? color.accent : color.line2,
            borderWidth: activo ? 7 : 2,
          },
        ]}
      />
    </Pressable>
  );
}

/** Botón destructivo relleno (`.btn` con fondo `--pb` y tinta blanca, usado en Salir y Expulsar). */
export function BotonRojo({
  texto,
  onPress,
  deshabilitado = false,
}: {
  texto: string;
  onPress: () => void;
  deshabilitado?: boolean;
}) {
  const { color } = useTema();
  return (
    <View style={[styles.rojoMarco, { backgroundColor: deshabilitado ? color.surface2 : color.pillBad }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: deshabilitado }}
        disabled={deshabilitado}
        onPress={onPress}
        android_ripple={!deshabilitado && ANDROID ? { color: "rgba(255,255,255,0.24)", borderless: false } : undefined}
        style={({ pressed }) => [styles.rojoBase, !ANDROID && pressed && !deshabilitado && styles.pulsado]}
      >
        <Text numberOfLines={1} style={[styles.rojoTexto, { color: deshabilitado ? color.muted : color.pillInk }]}>
          {texto}
        </Text>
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
  radioFila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 56, paddingVertical: 8, gap: 12 },
  radioTexto: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  radioCirculo: { width: 24, height: 24, borderRadius: 12 },
  rojoMarco: { width: "100%", borderRadius: 25, overflow: "hidden" },
  rojoBase: { minHeight: 50, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  rojoTexto: { fontSize: 17, fontWeight: "600", textAlign: "center" },
  pulsado: { opacity: 0.7 },
});
