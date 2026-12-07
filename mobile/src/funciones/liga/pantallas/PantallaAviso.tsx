import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { useListaAvisos } from "../consultas/avisos";
import { cuando, textoAviso } from "../avisos/textoAviso";

/** Detalle de un aviso (pantalla 39), en hoja como en la maqueta: cuándo, título, texto y a dónde lleva. */
export function PantallaAviso({ id }: { id: number }) {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const sesion = useSesion();
  const lista = useListaAvisos(sesion.estado === "dentro");

  if (lista.isPending) return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  const aviso = lista.data?.avisos.find((a) => a.id === id);
  const texto = aviso ? textoAviso(aviso, t, locale) : null;
  if (!aviso || !texto) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <Vacio titulo={t("app_avisos_vacio_t")} />
      </PaginaDetalle>
    );
  }

  return (
    <PaginaDetalle hoja titulo={t("app_avisos")}>
      <View style={{ gap: 4 }}>
        <Text style={[styles.cuando, { color: color.muted }]}>{cuando(aviso.creado, new Date(), locale)}</Text>
        <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>{texto.titulo}</Text>
      </View>
      <Text style={[styles.texto, { color: color.ink2 }]}>{texto.texto}</Text>
      {texto.ir && (
        <Boton
          pastilla
          texto={t(texto.ir === "cartera" ? "app_avisos_ver_cartera" : "app_avisos_ver_clasificacion")}
          onPress={() => router.replace(texto.ir === "cartera" ? "/(pestanas)/mias" : "/(pestanas)/liga")}
        />
      )}
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  cuando: { fontSize: 13, lineHeight: 18 },
  titulo: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.3 },
  texto: { fontSize: 15, lineHeight: 22 },
});
