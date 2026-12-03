import { Tabs } from "expo-router";
import { BarraPestanas } from "@/compartido/ui/BarraPestanas";

// Cinco destinos, como en la maqueta: Liga, Privadas, Crear, Mías y Cuenta.
export default function PestanasLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <BarraPestanas {...props} />}>
      <Tabs.Screen name="liga/index" />
      <Tabs.Screen name="privadas/index" />
      <Tabs.Screen name="crear/index" />
      <Tabs.Screen name="mias/index" />
      <Tabs.Screen name="cuenta/index" />
    </Tabs>
  );
}
