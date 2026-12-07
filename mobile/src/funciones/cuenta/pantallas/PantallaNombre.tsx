import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useYo } from "@/compartido/liga/datos";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { Boton } from "@/compartido/ui/Boton";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useCambiarAlias } from "../consultas/cuenta";
import { aliasLimpio } from "../modelo/cuenta";
import { CampoCuenta, MarcoCuenta } from "./Marco";

/** Nombre en la liga (R31): campo único, nota explicativa y botón principal de guardado. */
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
    <MarcoCuenta titulo={t("app_cuenta_nombre_titulo")}>
      <View style={styles.bloque}>
        <CampoCuenta
          value={texto}
          onChangeText={(v) => {
            setValor(v);
            setError(null);
          }}
          maxLength={20}
          spellCheck={false}
          returnKeyType="done"
          onSubmitEditing={guardar}
          accessibilityLabel={t("account_nombre_liga")}
          derecha={
            texto ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("account_borrar_nombre_aria")}
                onPress={() => {
                  setValor("");
                  setError(null);
                }}
                hitSlop={10}
                style={styles.borrar}
              >
                <View style={[styles.limpiar, { backgroundColor: color.muted }]}>
                  <Text style={{ color: color.surface, fontSize: 11, fontWeight: "700", lineHeight: 13 }}>✕</Text>
                </View>
              </Pressable>
            ) : null
          }
        />
        <Text style={[styles.mini, { color: color.muted }]}>{t("account_nombre_pie", { count: 3 })}</Text>
        <Mensaje texto={error} />
        <View style={styles.accion}>
          <Boton
            texto={cambiar.isPending ? t("account_guardando") : t("account_guardar")}
            onPress={guardar}
            deshabilitado={!puede}
          />
        </View>
      </View>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 8 },
  mini: { fontSize: 13, lineHeight: 18, paddingHorizontal: 2 },
  accion: { marginTop: 10 },
  borrar: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  limpiar: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
});
