import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useYo } from "@/compartido/liga/datos";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useCambiarAlias } from "../consultas/cuenta";
import { aliasLimpio } from "../modelo/cuenta";
import { MarcoCuenta, Pie } from "./Marco";

/** Nombre en la liga (pantalla 41): el alias, con el tope de cambios que pone el servidor. */
export function PantallaNombre() {
  const t = useTranslations();
  const router = useRouter();
  const aviso = useToast();
  const { color } = useTema();
  const dentro = useSesion().estado === "dentro";
  const yo = useYo(dentro);
  const cambiar = useCambiarAlias();
  const [valor, setValor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const actual = yo.data?.alias ?? "";
  const texto = valor ?? actual;
  const limpio = aliasLimpio(texto);
  const puede = limpio !== "" && limpio !== actual && !cambiar.isPending;

  const guardar = () => {
    if (!puede) return;
    setError(null);
    cambiar.mutate(texto, {
      onSuccess: () => {
        aviso.mostrar({ texto: t("app_cuenta_guardado") });
        router.back();
      },
      onError: (e) => setError(e.message),
    });
  };

  return (
    <MarcoCuenta titulo={t("app_cuenta_nombre_titulo")} accion={{ texto: t("account_guardar"), onPress: guardar, desactivada: !puede }}>
      <View style={[styles.caja, { backgroundColor: color.surface }]}>
        <TextInput
          value={texto}
          onChangeText={(v) => { setValor(v); setError(null); }}
          maxLength={20}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="done"
          onSubmitEditing={guardar}
          accessibilityLabel={t("account_nombre_liga")}
          style={[styles.campo, { color: color.ink }]}
        />
        {texto ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("account_borrar_nombre_aria")} onPress={() => { setValor(""); setError(null); }} hitSlop={10} style={styles.borrar}>
            {/* Borrar el campo: círculo gris relleno con la ✕, como en iOS. */}
            <View style={[styles.limpiar, { backgroundColor: color.muted }]}>
              <Text style={{ color: color.surface, fontSize: 11, fontWeight: "700", lineHeight: 13 }}>✕</Text>
            </View>
          </Pressable>
        ) : null}
      </View>
      <Pie mal={!!error}>{error ?? t("account_nombre_pie", { count: 3 })}</Pie>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  caja: { flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 4, minHeight: 50, borderRadius: Platform.OS === "android" ? 16 : 10 },
  limpiar: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  campo: { flex: 1, fontSize: 17, paddingVertical: 12 },
  borrar: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
});
