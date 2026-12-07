import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useBorrarCuenta } from "../consultas/cuenta";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";

import { MarcoCuenta, Pie } from "./Marco";
import { useDescargarMisDatos } from "./exportar";

/** Borrar la cuenta (pantalla 47): qué se va, qué se queda y una palabra para confirmar. */
export function PantallaBorrar() {
  const t = useTranslations();
  const router = useRouter();
  const sesiones = useSesiones();
  const { color, medidas } = useTema();
  const palabra = t("account_palabra_baja");
  const [escrita, setEscrita] = useState("");
  const [error, setError] = useState<string | null>(null);
  const borrar = useBorrarCuenta();
  const datos = useDescargarMisDatos();

  const puede = escrita.trim().toUpperCase() === palabra.toUpperCase() && !borrar.isPending;
  const confirmar = () => {
    if (!puede) return;
    setError(null);
    borrar.mutate(escrita.trim(), {
      onSuccess: async () => {
        await sesiones.cerrar();
        router.replace("/liga");
      },
      onError: (e) => setError(e.message),
    });
  };

  // Como en la maqueta: cada qué se va o se queda es una fila de lista, con su cabecera en gris.
  const bloque = (titulo: string, lineas: string[]) => (
    <View style={{ gap: 8 }}>
      <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 4 }}>{titulo}</Text>
      <Lista>
        {lineas.map((l) => (
          <Text key={l} style={{ color: color.ink, fontSize: 17, lineHeight: 22, paddingVertical: 14 }}>{l}</Text>
        ))}
      </Lista>
    </View>
  );

  return (
    <MarcoCuenta titulo={t("account_titulo_borrar")}>
      {bloque(t("account_baja_se_borra"), [t("account_baja_perfil"), t("account_baja_creditos"), t("account_baja_datos")])}
      <Pie>{t("account_baja_no_deshacer")}</Pie>
      {bloque(t("account_baja_se_queda"), [t("account_baja_estrategias")])}

      <View style={{ marginTop: 28 }}>
        <Lista>
          <Fila
            titulo={datos.cargando ? t("account_preparando") : t("account_baja_descargar_antes")}
            tinta={color.accent}
            alPulsar={datos.cargando ? undefined : () => void datos.descargar()}
          />
        </Lista>
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 4 }}>
          {t("account_baja_confirmar_cab", { palabra })}
        </Text>
        <Lista>
          <View style={{ minHeight: 50, justifyContent: "center" }}>
          <TextInput
            value={escrita}
            onChangeText={(v) => { setEscrita(v); setError(null); }}
            placeholder={palabra}
            placeholderTextColor={color.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            accessibilityLabel={t("account_confirmar_baja", { palabra })}
            style={[styles.campo, { color: color.ink }]}
          />
        </View>
        </Lista>
      </View>

      {error ? <Pie mal>{error}</Pie> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !puede }} disabled={!puede} onPress={confirmar} style={[styles.peligro, { backgroundColor: color.badBg, borderRadius: medidas.controlRadius, opacity: puede ? 1 : 0.45 }]}>
        <Text style={{ color: color.bad, fontSize: medidas.controlFont, fontWeight: "600" }}>{borrar.isPending ? t("account_borrando") : t("account_borrar_cuenta")}</Text>
      </Pressable>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  peligro: { minHeight: 52, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  grupo: { padding: 16, gap: 10 },
  caja: { paddingHorizontal: 14, minHeight: 52, justifyContent: "center" },
  campo: { fontSize: 17, paddingVertical: 12 },
});
