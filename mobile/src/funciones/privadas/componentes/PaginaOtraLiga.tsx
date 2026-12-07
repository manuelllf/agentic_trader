import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";

type Props = {
  tieneLigas: boolean;
  puedeCrear: boolean;
  alCrear: () => void;
  alUnirme: () => void;
};

/** Última página del paginador (o única si no hay ligas): «Otra liga» / «Compite con tu grupo». */
export function PaginaOtraLiga({ tieneLigas, puedeCrear, alCrear, alUnirme }: Props) {
  const t = useTranslations();
  const { color } = useTema();

  return (
    <View style={styles.pagina}>
      <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
        {tieneLigas ? t("app_liga_privadas_otra_t") : t("app_liga_privadas_vacio_t")}
      </Text>
      <Text style={[styles.frase, { color: color.ink2 }]}>
        {tieneLigas ? t("app_liga_privadas_otra_d") : t("app_liga_privadas_vacio_d")}
      </Text>
      <View style={styles.resorte} />
      <View style={styles.acciones}>
        {puedeCrear && (
          <Boton texto={t("app_privadas_crear_menu")} onPress={alCrear} />
        )}
        <Boton
          neutro={puedeCrear}
          texto={t("app_privadas_unirme_menu")}
          onPress={alUnirme}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pagina: { flex: 1, paddingHorizontal: 16, paddingTop: 30, paddingBottom: 14 },
  titulo: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: -0.68 },
  frase: { fontSize: 19, lineHeight: 26, fontWeight: "500", marginTop: 12 },
  resorte: { flex: 1 },
  acciones: { gap: 10, marginTop: 20 },
});
