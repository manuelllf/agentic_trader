import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useCompletarPerfil } from "../consultas/completar";
import { CampoAcceso, CasillaLegal } from "./PiezasAcceso";

type Props = { pedirEdad: boolean; pedirTerminos: boolean };

/** Completar la cuenta: edad y aceptación de términos con el lenguaje de la maqueta. */
export function PantallaCompletar({ pedirEdad, pedirTerminos }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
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
    completar.mutate(
      { edad: pedirEdad ? anios : null, aceptar: pedirTerminos },
      {
        onSuccess: () => router.replace("/liga"),
        onError: () => setError(t("app_error_generico")),
      },
    );
  };

  return (
    <PaginaDetalle titulo={t("auth_completa_titulo")}>
      <View style={styles.bloque}>
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("auth_completa_texto")}</Text>
        {pedirEdad && (
          <CampoAcceso
            placeholder={t("auth_edad_etiqueta")}
            value={edad}
            onChangeText={(v) => {
              setEdad(v);
              setError(null);
            }}
            keyboardType="number-pad"
            returnKeyType="done"
            onSubmitEditing={enviar}
            accessibilityLabel={t("auth_edad_etiqueta")}
          />
        )}
        {pedirTerminos && (
          <CasillaLegal marcada={terminos} onAlternar={() => setTerminos((v) => !v)} texto={t("auth_aceptacion_legal")} />
        )}
        <Mensaje texto={error} />
        <Boton
          texto={completar.isPending ? t("auth_guardando") : t("auth_completa_guardar")}
          onPress={enviar}
          deshabilitado={completar.isPending || !terminos}
        />
      </View>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 12 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
