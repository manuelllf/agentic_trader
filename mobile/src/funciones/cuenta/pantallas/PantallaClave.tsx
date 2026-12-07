import { useState } from "react";
import { Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { claveValida } from "../modelo/cuenta";
import { MarcoCuenta, Pie } from "./Marco";

/** Cambiar la contraseña (pantalla 42). Con la sesión abierta no hace falta la anterior. */
export function PantallaClave() {
  const t = useTranslations();
  const router = useRouter();
  const aviso = useToast();
  const sesiones = useSesiones();
  const { color } = useTema();
  const [nueva, setNueva] = useState("");
  const [repite, setRepite] = useState("");
  const [ver, setVer] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const puede = nueva.length > 0 && repite.length > 0 && !ocupado;

  const cambiar = async () => {
    if (!puede) return;
    if (!claveValida(nueva)) { setError(t("account_clave_invalida")); return; }
    if (nueva !== repite) { setError(t("account_contrasenas_distintas")); return; }
    setOcupado(true);
    setError(null);
    try {
      await sesiones.cambiarClave(nueva);
      aviso.mostrar({ texto: t("account_clave_cambiada") });
      router.back();
    } catch {
      setError(t("account_cambio_fallo"));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <MarcoCuenta titulo={t("account_clave")} accion={{ texto: t("account_cambiar"), onPress: cambiar, desactivada: !puede }}>
      {/* Los dos campos en un grupo con separador, como las celdas de la maqueta. */}
      <View style={[styles.grupo, { backgroundColor: color.surface }]}>
        {[
          { valor: nueva, cambiar: (v: string) => { setNueva(v); setError(null); }, etiqueta: t("account_clave_nueva") },
          { valor: repite, cambiar: (v: string) => { setRepite(v); setError(null); }, etiqueta: t("account_clave_repite") },
        ].map((campo, i) => (
          <View key={campo.etiqueta} style={styles.caja}>
            {i > 0 && <View style={[styles.separador, { backgroundColor: color.line }]} />}
            <TextInput
              value={campo.valor}
              onChangeText={campo.cambiar}
              placeholder={campo.etiqueta}
              placeholderTextColor={color.muted}
              secureTextEntry={!ver}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="newPassword"
              accessibilityLabel={campo.etiqueta}
              style={[styles.campo, { color: color.ink }]}
            />
              <Pressable accessibilityRole="button" accessibilityLabel={ver ? t("auth_ocultar_contrasena") : t("auth_mostrar_contrasena")} onPress={() => setVer((v) => !v)} hitSlop={10} style={styles.ojo}>
                <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color.muted} strokeWidth={1.7}>
                  <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                  <Path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
                  {ver ? <Path d="m3 3 18 18" /> : null}
                </Svg>
              </Pressable>
          </View>
        ))}
      </View>

      <Pie mal={!!error}>{error ?? t("auth_clave_requisitos")}</Pie>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  grupo: { borderRadius: Platform.OS === "android" ? 16 : 10, overflow: "hidden" },
  caja: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 16, paddingRight: 4, minHeight: 50 },
  separador: { position: "absolute", top: 0, left: 16, right: 0, height: StyleSheet.hairlineWidth },
  ojo: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  campo: { flex: 1, fontSize: 17, paddingVertical: 12 },
});
