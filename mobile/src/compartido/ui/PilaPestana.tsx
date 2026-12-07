import { Platform } from "react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { useTema } from "@/compartido/tema/useTema";

const IOS = Platform.OS === "ios";
const VIDRIO = IOS && isLiquidGlassAvailable();

/** Pila de cada pestaña: habilita la UINavigationBar nativa con scroll edge effect en iOS. */
export function PilaPestana() {
  const { color } = useTema();
  return (
    <Stack
      screenOptions={{
        // Sin título propio, VoiceOver leía el nombre de la ruta («index»).
        title: "Vennett",
        headerShown: IOS,
        headerTransparent: VIDRIO,
        headerShadowVisible: false,
        headerStyle: VIDRIO ? undefined : { backgroundColor: color.bg },
        headerTintColor: color.accent,
        headerTitleStyle: { color: color.ink },
        contentStyle: { backgroundColor: color.bg },
      }}
    />
  );
}
