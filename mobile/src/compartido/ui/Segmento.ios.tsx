import { StyleSheet, View } from "react-native";
import { Host, Picker, Text as SwiftText } from "@expo/ui/swift-ui";
import { controlSize, pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { useTema } from "@/compartido/tema/useTema";
import type { PropsSegmento } from "@/compartido/ui/Segmento";

/** Segmentado nativo de iOS (SwiftUI `Picker` con estilo `segmented` vía `@expo/ui`). */
export function Segmento<T extends string>({ opciones, valor, alElegir, estilo, compacto = false }: PropsSegmento<T>) {
  const { color, esquema } = useTema();
  return (
    <View style={estilo}>
      <Host
        matchContents={{ vertical: true }}
        colorScheme={esquema === "oscuro" ? "dark" : "light"}
        seedColor={color.accent}
        style={styles.host}
      >
        <Picker
          selection={valor}
          onSelectionChange={(seleccion) => {
            if (seleccion != null) alElegir(seleccion as T);
          }}
          modifiers={[pickerStyle("segmented"), ...(compacto ? [controlSize("small")] : [])]}
        >
          {opciones.map((o) => (
            <SwiftText key={o.valor} modifiers={[tag(o.valor)]}>
              {o.texto}
            </SwiftText>
          ))}
        </Picker>
      </Host>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { width: "100%" },
});
