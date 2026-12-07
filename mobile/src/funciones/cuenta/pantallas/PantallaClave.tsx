import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { claveValida } from "../modelo/cuenta";
import { CampoCuenta, MarcoCuenta } from "./Marco";

/** Cambiar la contraseña (R32): dos campos separados, requisitos y botón principal. */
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
    if (!claveValida(nueva)) {
      setError(t("account_clave_invalida"));
      return;
    }
    if (nueva !== repite) {
      setError(t("account_contrasenas_distintas"));
      return;
    }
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

  const ojo = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={ver ? t("auth_ocultar_contrasena") : t("auth_mostrar_contrasena")}
      onPress={() => setVer((v) => !v)}
      hitSlop={10}
      style={styles.ojo}
    >
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color.muted} strokeWidth={1.7}>
        <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
        <Path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
        {ver ? <Path d="m3 3 18 18" /> : null}
      </Svg>
    </Pressable>
  );

  return (
    <MarcoCuenta titulo={t("account_clave")}>
      <View style={styles.campos}>
        <CampoCuenta
          value={nueva}
          onChangeText={(v) => {
            setNueva(v);
            setError(null);
          }}
          placeholder={t("account_clave_nueva")}
          secureTextEntry={!ver}
          textContentType="newPassword"
          accessibilityLabel={t("account_clave_nueva")}
          derecha={ojo}
        />
        <CampoCuenta
          value={repite}
          onChangeText={(v) => {
            setRepite(v);
            setError(null);
          }}
          placeholder={t("account_clave_repite")}
          secureTextEntry={!ver}
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={() => void cambiar()}
          accessibilityLabel={t("account_clave_repite")}
          derecha={ojo}
        />
        <Text style={[styles.mini, { color: color.muted }]}>{t("auth_clave_requisitos")}</Text>
        <Mensaje texto={error} />
        <View style={styles.accion}>
          <Boton
            texto={ocupado ? t("account_enviando") : t("account_cambiar")}
            onPress={() => void cambiar()}
            deshabilitado={!puede}
          />
        </View>
      </View>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  campos: { gap: 10 },
  mini: { fontSize: 13, lineHeight: 18, paddingHorizontal: 2 },
  accion: { marginTop: 8 },
  ojo: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
