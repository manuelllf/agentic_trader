import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Campo } from "@/compartido/ui/Campo";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useCompletarPerfil } from "../consultas/completar";

type Props = { pedirEdad: boolean; pedirTerminos: boolean };

/** Completar la cuenta (pantalla 12): edad para el premio y aceptación de los términos. */
export function PantallaCompletar({ pedirEdad, pedirTerminos }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
  const [edad, setEdad] = useState("");
  const [terminos, setTerminos] = useState(!pedirTerminos);
  const [error, setError] = useState<string | null>(null);
  const completar = useCompletarPerfil();

  const enviar = () => {
    const anios = Number.parseInt(edad, 10);
    if (pedirEdad && (!Number.isInteger(anios) || anios < 14)) {
      setError(Number.isInteger(anios) ? t("auth_edad_minima") : t("auth_edad_no_valida"));
      return;
    }
    if (!terminos) {
      setError(t("auth_completa_campos"));
      return;
    }
    setError(null);
    completar.mutate({ edad: pedirEdad ? anios : null, aceptar: pedirTerminos }, {
      onSuccess: () => router.replace("/liga"),
      onError: () => setError(t("app_error_generico")),
    });
  };

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]} keyboardShouldPersistTaps="handled">
      <Cabecera titulo={t("auth_completa_titulo")} />
      <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{t("auth_completa_texto")}</Text>
      {pedirEdad && (
        <>
          <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>{t("auth_edad_etiqueta")}</Text>
          <Campo placeholder={t("auth_campo_edad")} value={edad} onChangeText={setEdad} keyboardType="number-pad" />
        </>
      )}
      {pedirTerminos && (
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: terminos }} onPress={() => setTerminos(!terminos)} style={styles.fila}>
          <View style={[styles.marca, { borderColor: color.line2, backgroundColor: terminos ? color.btn : "transparent" }]} />
          <Text style={{ color: color.ink2, fontSize: medidas.controlFont, flex: 1 }}>{t("app_registro_terminos")}</Text>
        </Pressable>
      )}
      <Mensaje texto={error} />
      <Boton texto={completar.isPending ? t("auth_guardando") : t("auth_completa_guardar")} onPress={enviar} deshabilitado={completar.isPending} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 12 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  marca: { width: 22, height: 22, borderRadius: 6, borderWidth: 1 },
});
