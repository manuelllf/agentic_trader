import { Platform } from "react-native";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { Tabs } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { BarraAndroid, IconoPestana } from "@/compartido/ui/BarraAndroid";

// Cinco destinos: Liga, Privadas, Crear, Mías y Cuenta. En iOS la barra es nativa (Liquid Glass);
// en Android, una cápsula flotante Material (la de la maqueta).
export default function PestanasLayout() {
  return Platform.OS === "android" ? <PestanasAndroid /> : <PestanasIos />;
}

function PestanasIos() {
  const t = useTranslations();
  const { color, esquema } = useTema();
  // Maqueta iOS: cápsula de cristal; la activa en petróleo, el resto con la tinta del cristal. Al bajar, se encoge.
  const tinta = esquema === "oscuro" ? "#E5E5EA" : "#3A3A3C";
  return (
    <NativeTabs
      tintColor={color.accent}
      iconColor={{ default: tinta, selected: color.accent }}
      labelStyle={{ default: { color: tinta, fontSize: 11 }, selected: { color: color.accent, fontSize: 11 } }}
      minimizeBehavior="onScrollDown"
    >
      <NativeTabs.Trigger name="liga/index">
        <NativeTabs.Trigger.Icon sf={{ default: "chart.bar", selected: "chart.bar.fill" }} md="bar_chart" />
        <NativeTabs.Trigger.Label>{t("common_liga")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="privadas/index">
        <NativeTabs.Trigger.Icon sf={{ default: "person.2", selected: "person.2.fill" }} md="group" />
        <NativeTabs.Trigger.Label>{t("common_privadas")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="crear/index">
        <NativeTabs.Trigger.Icon sf={{ default: "plus.circle", selected: "plus.circle.fill" }} md="add_circle" />
        <NativeTabs.Trigger.Label>{t("common_crear")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="mias/index">
        <NativeTabs.Trigger.Icon sf={{ default: "square.stack.3d.up", selected: "square.stack.3d.up.fill" }} md="layers" />
        <NativeTabs.Trigger.Label>{t("common_mias")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="cuenta/index">
        <NativeTabs.Trigger.Icon sf={{ default: "person.crop.circle", selected: "person.crop.circle.fill" }} md="account_circle" />
        <NativeTabs.Trigger.Label>{t("common_cuenta")}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

function PestanasAndroid() {
  const t = useTranslations();
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <BarraAndroid {...props} />}>
      <Tabs.Screen name="liga/index" options={{ title: t("common_liga"), tabBarIcon: ({ color }) => <IconoPestana nombre="liga" color={String(color)} /> }} />
      <Tabs.Screen name="privadas/index" options={{ title: t("common_privadas"), tabBarIcon: ({ color }) => <IconoPestana nombre="privadas" color={String(color)} /> }} />
      <Tabs.Screen name="crear/index" options={{ title: t("common_crear"), tabBarIcon: ({ color }) => <IconoPestana nombre="crear" color={String(color)} /> }} />
      <Tabs.Screen name="mias/index" options={{ title: t("common_mias"), tabBarIcon: ({ color }) => <IconoPestana nombre="mias" color={String(color)} /> }} />
      <Tabs.Screen name="cuenta/index" options={{ title: t("common_cuenta"), tabBarIcon: ({ color }) => <IconoPestana nombre="cuenta" color={String(color)} /> }} />
    </Tabs>
  );
}
