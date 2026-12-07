import { useEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import { Host, Slider } from "@expo/ui/swift-ui";
import { accessibilityLabel, tint } from "@expo/ui/swift-ui/modifiers";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import type { PropsDeslizador } from "@/compartido/ui/Deslizador";

/** Deslizador nativo de iOS (SwiftUI `Slider` vía `@expo/ui`), con pasos, tinte petróleo y VoiceOver nativo. */
export function Deslizador({ etiqueta, min, max, paso = 1, valor, alCambiar }: PropsDeslizador) {
  const { color, esquema } = useTema();
  const minSeguro = Number.isFinite(min) ? min : 0;
  const maxSeguro = Number.isFinite(max) && max >= minSeguro ? max : minSeguro;
  const pasoSeguro = Number.isFinite(paso) && paso > 0 ? paso : 1;
  const valorSeguro = Number.isFinite(valor) ? Math.min(maxSeguro, Math.max(minSeguro, valor)) : minSeguro;
  const ultimo = useRef(valorSeguro);
  useEffect(() => {
    ultimo.current = valorSeguro;
  }, [valorSeguro]);

  const manejarCambio = (v: number) => {
    if (!Number.isFinite(v)) return;
    const redondeado = Math.round((v - minSeguro) / pasoSeguro) * pasoSeguro + minSeguro;
    const nuevo = Math.min(maxSeguro, Math.max(minSeguro, Number(redondeado.toFixed(6))));
    if (nuevo !== ultimo.current) {
      ultimo.current = nuevo;
      hapticaSeleccion();
      alCambiar(nuevo);
    }
  };

  return (
    <Host
      matchContents={{ vertical: true }}
      colorScheme={esquema === "oscuro" ? "dark" : "light"}
      seedColor={color.accent}
      style={styles.host}
    >
      <Slider
        value={valorSeguro}
        min={minSeguro}
        max={maxSeguro}
        step={pasoSeguro}
        onValueChange={manejarCambio}
        modifiers={[tint(color.accent), accessibilityLabel(etiqueta)]}
      />
    </Host>
  );
}

const styles = StyleSheet.create({
  host: { width: "100%", minHeight: 44, justifyContent: "center" },
});
