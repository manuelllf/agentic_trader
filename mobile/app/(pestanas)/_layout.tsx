import { Tabs } from "expo-router";
import { useTranslations } from "use-intl";

// Cuatro destinos principales. Se cambiará a NativeTabs cuando lleguen las pantallas de F4.
export default function PestanasLayout() {
  const t = useTranslations();
  // Sin iconos de librería (el plan no admite packs): los iconos propios llegan con el diseño de F4.
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarIcon: () => null }}>
      <Tabs.Screen name="liga/index" options={{ title: t("common_liga") }} />
      <Tabs.Screen name="privadas/index" options={{ title: t("common_privadas") }} />
      <Tabs.Screen name="crear/index" options={{ title: t("common_crear") }} />
      <Tabs.Screen name="mias/index" options={{ title: t("common_mias") }} />
    </Tabs>
  );
}
