import { StyleSheet } from "react-native";
import { Button, Host, Image, Menu } from "@expo/ui/swift-ui";
import { accessibilityLabel, contentShape, frame, shapes } from "@expo/ui/swift-ui/modifiers";
import { useTema } from "@/compartido/tema/useTema";
import type { PropsMenuPuntos } from "@/compartido/ui/MenuPuntos";

/** Tres puntos con el menú del sistema de iOS: Liquid Glass, símbolos SF y VoiceOver de serie. */
export function MenuPuntos({ etiqueta, acciones }: PropsMenuPuntos) {
  const { color, esquema } = useTema();
  return (
    <Host colorScheme={esquema === "oscuro" ? "dark" : "light"} style={styles.marco}>
      <Menu
        modifiers={[accessibilityLabel(etiqueta)]}
        label={
          <Image
            systemName="ellipsis"
            size={19}
            color={color.muted}
            modifiers={[frame({ width: 44, height: 44 }), contentShape(shapes.rectangle())]}
          />
        }
      >
        {acciones.map((a) => (
          <Button
            key={a.texto}
            label={a.texto}
            systemImage={a.sf}
            role={a.destructiva ? "destructive" : "default"}
            onPress={a.onPress}
          />
        ))}
      </Menu>
    </Host>
  );
}

const styles = StyleSheet.create({ marco: { width: 44, height: 44 } });
