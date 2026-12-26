import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useBorrarCuenta } from "../consultas/cuenta";
import { CampoCuenta, MarcoCuenta } from "./Marco";
import { useDescargarMisDatos } from "./exportar";

const ANDROID = Platform.OS === "android";

/** Borrar la cuenta (R35): qué se borra, qué se queda, descarga previa y confirmación con palabra. */
export function PantallaBorrar() {
  const t = useTranslations();
  const router = useRouter();
  const sesiones = useSesiones();
  const { color } = useTema();
  const palabra = t("account_palabra_baja");
  const [escrita, setEscrita] = useState("");
  const [error, setError] = useState<string | null>(null);
  const borrar = useBorrarCuenta();
  const datos = useDescargarMisDatos();
  const cliente = useQueryClient();

  const puede = escrita.trim().toUpperCase() === palabra.toUpperCase() && !borrar.isPending;
  const confirmar = () => {
    if (!puede) return;
    setError(null);
    borrar.mutate(escrita.trim(), {
      onSuccess: async () => {
        try {
          await sesiones.cerrar();
        } catch {
          // La cuenta ya está borrada en el servidor, pero la sesión sigue aquí: se avisa y no se mueve.
          setError(t("system_operation_failed"));
          return;
        }
        // Sin esto, la caché persistida mostraría datos de la cuenta borrada a la siguiente.
        cliente.clear();
        router.replace("/liga");
      },
      onError: (e) => setError(e.message),
    });
  };

  return (
    <MarcoCuenta titulo={t("account_titulo_borrar")}>
      <View style={styles.bloque}>
        <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("account_baja_se_borra")}</Text>
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_cuenta_borrar_que")}</Text>
      </View>

      <View style={styles.bloque}>
        <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("account_baja_se_queda")}</Text>
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_cuenta_borrar_queda")}</Text>
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={datos.cargando}
        onPress={() => void datos.descargar()}
        hitSlop={8}
        style={styles.enlace}
      >
        <Text style={[styles.enlaceTexto, { color: color.accent, opacity: datos.cargando ? 0.5 : 1 }]}>
          {datos.cargando ? t("account_preparando") : t("account_baja_descargar_antes")}
        </Text>
      </Pressable>

      <View style={styles.confirmacion}>
        <CampoCuenta
          value={escrita}
          onChangeText={(v) => {
            setEscrita(v);
            setError(null);
          }}
          placeholder={t("app_cuenta_borrar_ph", { palabra })}
          autoCapitalize="characters"
          returnKeyType="done"
          onSubmitEditing={confirmar}
          accessibilityLabel={t("account_confirmar_baja", { palabra })}
        />
        <Mensaje texto={error} />
        <View style={[styles.marcoBoton, { backgroundColor: puede ? color.pillBad : color.surface2 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !puede }}
            disabled={!puede}
            onPress={confirmar}
            android_ripple={puede && ANDROID ? { color: "rgba(255,255,255,0.25)", borderless: false } : undefined}
            style={({ pressed }) => [styles.peligro, !ANDROID && pressed && puede && { opacity: 0.7 }]}
          >
            <Text style={[styles.peligroTexto, { color: puede ? "#FFFFFF" : color.muted }]}>
              {borrar.isPending ? t("account_borrando") : t("account_borrar_cuenta")}
            </Text>
          </Pressable>
        </View>
        <Text style={[styles.mini, { color: color.muted }]}>{t("account_baja_no_deshacer")}</Text>
      </View>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 6 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  enlace: { minHeight: 40, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
  confirmacion: { gap: 12 },
  marcoBoton: { borderRadius: 25, overflow: "hidden" },
  peligro: { minHeight: 50, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  peligroTexto: { fontSize: 17, fontWeight: "600" },
  mini: { fontSize: 13, lineHeight: 18 },
});
