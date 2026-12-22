import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SvgXml } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { CampoCuenta, MarcoCuenta } from "./Marco";

type Estado =
  | { paso: "hecho" }
  | { paso: "codigo"; factorId: string }
  | { paso: "alta"; factorId: string; qr: string; secreto: string };

const LONGITUD_CODIGO = 6;

/** El QR llega como una imagen SVG en un enlace de datos; se pinta tal cual. */
function svgDeQr(qr: string): string {
  const coma = qr.indexOf(",");
  return coma < 0 ? qr : decodeURIComponent(qr.slice(coma + 1));
}

/** Verificación en dos pasos (R33): botones de app de códigos, código de 6 cifras y QR opcional. */
export function PantallaDosPasos() {
  const t = useTranslations();
  const sesiones = useSesiones();
  const aviso = useToast();
  const cliente = useQueryClient();
  const { color } = useTema();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verQr, setVerQr] = useState(false);

  const estado = useQuery({
    queryKey: ["cuenta", "dos-pasos"],
    // Con ventana: volver a la app no debe inscribir otro factor; guardar invalida la clave.
    staleTime: 60_000,
    gcTime: 0,
    queryFn: async (): Promise<Estado> => {
      const niveles = await sesiones.niveles();
      if (niveles.actual === "aal2") return { paso: "hecho" };
      const factores = await sesiones.factoresTotp();
      const activo = factores.find((f) => f.verificado);
      if (activo) return { paso: "codigo", factorId: activo.id };
      const alta = await sesiones.inscribirTotp();
      return { paso: "alta", factorId: alta.id, qr: alta.qr, secreto: alta.secreto };
    },
  });

  const verificar = useMutation({
    mutationFn: async (factorId: string) => {
      await sesiones.verificarTotp(factorId, codigo.trim());
      await sesiones.refrescar();
    },
    onSuccess: () => {
      setCodigo("");
      setError(null);
      aviso.mostrar({ texto: t("account_verif_activada") });
      void cliente.invalidateQueries({ queryKey: ["cuenta", "dos-pasos"] });
      void cliente.invalidateQueries({ queryKey: ["liga", "yo"] });
    },
    onError: () => setError(t("account_codigo_invalido")),
  });

  const actual = estado.data;
  const puede = actual !== undefined && actual.paso !== "hecho" && codigo.trim().length === LONGITUD_CODIGO && !verificar.isPending;

  return (
    <MarcoCuenta titulo={t("account_titulo_verificacion")}>
      {estado.isPending ? <ActivityIndicator color={color.muted} style={styles.cargando} /> : null}
      {estado.isError ? <Mensaje texto={t("account_verificacion_preparar_fallo")} /> : null}

      {actual?.paso === "hecho" ? (
        <View style={styles.hecho}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("account_verif_activada")}</Text>
          <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_cuenta_verif_activa_desc")}</Text>
        </View>
      ) : null}

      {actual?.paso === "alta" ? (
        <View style={styles.bloque}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("app_cuenta_verif_paso1")}</Text>
          <View style={styles.botones}>
            <Boton
              secundario
              texto={t("app_dos_pasos_abrir_app")}
              onPress={() => {
                const limpio = actual.secreto.replace(/\s/g, "");
                const uri = `otpauth://totp/Vennett?secret=${encodeURIComponent(limpio)}&issuer=Vennett`;
                void Linking.openURL(uri).catch(() => aviso.mostrar({ texto: t("system_operation_failed") }));
              }}
            />
            <Boton
              neutro
              texto={t("app_cuenta_verif_copiar_clave")}
              onPress={() => {
                void Clipboard.setStringAsync(actual.secreto.replace(/\s/g, ""))
                  .then(() => aviso.mostrar({ texto: t("account_clave_copiada") }))
                  .catch(() => aviso.mostrar({ texto: t("system_operation_failed") }));
              }}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setVerQr((v) => !v)}
            hitSlop={8}
            style={styles.enlace}
          >
            <Text style={[styles.enlaceTexto, { color: color.accent }]}>
              {verQr ? t("app_cuenta_verif_ocultar_qr") : t("app_cuenta_verif_ver_qr")}
            </Text>
          </Pressable>
          {verQr ? (
            <View style={styles.qrBloque}>
              <View style={styles.qr}>
                <SvgXml xml={svgDeQr(actual.qr)} width={196} height={196} accessibilityLabel={t("account_qr_alt")} />
              </View>
              <Text selectable style={[styles.secreto, { color: color.ink, backgroundColor: color.surface2 }]}>
                {actual.secreto.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ")}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {actual && actual.paso !== "hecho" ? (
        <View style={styles.bloque}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
            {actual.paso === "alta" ? t("app_cuenta_verif_paso2") : t("account_verif_codigo_cab")}
          </Text>
          <CampoCuenta
            value={codigo}
            onChangeText={(v) => {
              setCodigo(v.replace(/\D/g, "").slice(0, LONGITUD_CODIGO));
              setError(null);
            }}
            keyboardType="number-pad"
            maxLength={LONGITUD_CODIGO}
            textContentType="oneTimeCode"
            returnKeyType="done"
            onSubmitEditing={() => {
              if (puede) verificar.mutate(actual.factorId);
            }}
            accessibilityLabel={t("account_verif_codigo_cab")}
            style={styles.codigoCampo}
          />
          <Mensaje texto={error} />
          <Boton
            texto={verificar.isPending ? t("account_comprobando") : t("account_verificar")}
            onPress={() => verificar.mutate(actual.factorId)}
            deshabilitado={!puede}
          />
          {actual.paso === "alta" ? (
            <Text style={[styles.mini, { color: color.muted }]}>{t("app_cuenta_verif_apps")}</Text>
          ) : null}
        </View>
      ) : null}
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  cargando: { paddingVertical: 32 },
  hecho: { gap: 8 },
  bloque: { gap: 12 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  botones: { gap: 10, marginTop: 4 },
  enlace: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
  qrBloque: { gap: 10, alignItems: "center", paddingVertical: 4 },
  qr: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14 },
  secreto: { width: "100%", padding: 14, borderRadius: 14, fontSize: 17, fontVariant: ["tabular-nums"], textAlign: "center", letterSpacing: 1 },
  codigoCampo: { textAlign: "center", fontSize: 24, letterSpacing: 7, fontVariant: ["tabular-nums"] },
  mini: { fontSize: 13, lineHeight: 18 },
});
