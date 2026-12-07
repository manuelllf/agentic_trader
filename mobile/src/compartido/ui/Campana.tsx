import { Platform, StyleSheet, View } from "react-native";
import { SymbolView } from "expo-symbols";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { BotonCabecera, colorIconoCabecera } from "@/compartido/ui/BotonCabecera";

type Props = { sinLeer?: number; alPulsar: () => void };

const IOS = Platform.OS === "ios";

/** Campana de avisos: con un punto si hay alguno sin leer. */
export function Campana({ sinLeer = 0, alPulsar }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const tinta = colorIconoCabecera(color);
  return (
    <BotonCabecera etiqueta={sinLeer > 0 ? t("app_avisos_sin_leer", { count: sinLeer }) : t("app_avisos")} alPulsar={alPulsar}>
      {IOS ? (
        <SymbolView name="bell" size={20} tintColor={tinta} />
      ) : (
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z" fill="none" stroke={tinta} strokeWidth={1.8} strokeLinejoin="round" />
          <Path d="M10 20a2 2 0 0 0 4 0" fill="none" stroke={tinta} strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
      )}
      {sinLeer > 0 && <View style={[styles.punto, { backgroundColor: color.accent }]} />}
    </BotonCabecera>
  );
}

const styles = StyleSheet.create({
  punto: { position: "absolute", top: 10, right: 10, width: 8, height: 8, borderRadius: 4 },
});
