import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { DatePicker, Host } from "@expo/ui/swift-ui";
import { datePickerStyle } from "@expo/ui/swift-ui/modifiers";
import { useTema } from "@/compartido/tema/useTema";
import { fechaLocalDesdeYmd, ymdDesdeFechaLocal } from "../modelo/seguimiento";
import type { PropsSelectorFecha } from "./SelectorFecha";

/**
 * Fecha de compra con el selector nativo de iOS (`@expo/ui`): se toca la fila
 * y se despliega el calendario; ninguna fecha posterior a hoy de Nueva York.
 */
export function SelectorFecha({ etiqueta, texto, valor, hoy, alCambiar, deshabilitado = false }: PropsSelectorFecha) {
  const { color, esquema } = useTema();
  const [abierto, setAbierto] = useState(false);
  const seleccion = fechaLocalDesdeYmd(valor) ?? fechaLocalDesdeYmd(hoy) ?? new Date();
  const limite = fechaLocalDesdeYmd(hoy);

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${etiqueta}: ${texto}`}
        accessibilityState={{ disabled: deshabilitado, expanded: abierto }}
        disabled={deshabilitado}
        onPress={() => setAbierto((v) => !v)}
        style={({ pressed }) => [styles.fila, pressed && styles.pulsada, deshabilitado && styles.deshabilitada]}
      >
        <Text style={[styles.etiqueta, { color: color.ink }]}>{etiqueta}</Text>
        <View style={styles.valor}>
          <Text style={[styles.texto, { color: color.ink }]}>{texto}</Text>
          <Text style={[styles.chev, { color: color.muted }]}>›</Text>
        </View>
      </Pressable>
      {abierto && !deshabilitado ? (
        <Host
          matchContents={{ vertical: true }}
          colorScheme={esquema === "oscuro" ? "dark" : "light"}
          seedColor={color.accent}
          style={styles.host}
        >
          <DatePicker
            title={etiqueta}
            selection={seleccion}
            range={{ end: limite ?? undefined }}
            displayedComponents={["date"]}
            onDateChange={(fecha) => {
              const ymd = ymdDesdeFechaLocal(fecha);
              if (ymd && ymd <= hoy) {
                alCambiar(ymd);
                setAbierto(false);
              }
            }}
            modifiers={[datePickerStyle("graphical")]}
          />
        </Host>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 4 },
  etiqueta: { fontSize: 16, lineHeight: 21, flexShrink: 0 },
  valor: { flexDirection: "row", alignItems: "center", gap: 6 },
  texto: { fontSize: 16, lineHeight: 21, fontVariant: ["tabular-nums"] },
  chev: { fontSize: 22, lineHeight: 22, width: 16, textAlign: "center" },
  pulsada: { opacity: 0.65 },
  deshabilitada: { opacity: 0.5 },
  host: { width: "100%", minHeight: 300, paddingHorizontal: 8, paddingBottom: 8 },
});
