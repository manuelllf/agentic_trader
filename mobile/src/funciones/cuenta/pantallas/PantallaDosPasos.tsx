import { useState } from "react";
import { ActivityIndicator, Linking, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SvgXml } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Pie, MarcoCuenta } from "./Marco";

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

/** Verificación en dos pasos (pantalla 43): dar de alta la app de códigos y pedir el código al entrar. */
export function PantallaDosPasos() {
  const t = useTranslations();
  const sesiones = useSesiones();
  const aviso = useToast();
  const cliente = useQueryClient();
  const { color, medidas } = useTema();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);

  const estado = useQuery({
    queryKey: ["cuenta", "dos-pasos"],
    staleTime: 0,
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
      {estado.isPending ? <ActivityIndicator color={color.muted} style={{ paddingVertical: 32 }} /> : null}
      {estado.isError ? <Pie mal>{t("account_verificacion_preparar_fallo")}</Pie> : null}

      {actual?.paso === "hecho" ? (
        <Pie>{t("account_sesion_verificada")}</Pie>
      ) : null}

      {actual?.paso === "alta" ? (
        <View style={{ gap: 16 }}>
          <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>{t("account_verif_paso1")}</Text>
          <Pie>{t("account_verif_apps")}</Pie>
          <View style={[styles.qr, { backgroundColor: "#FFFFFF", borderRadius: medidas.radiusCard }]}>
            <SvgXml xml={svgDeQr(actual.qr)} width={200} height={200} accessibilityLabel={t("account_qr_alt")} />
          </View>
          <Pie>{t("account_verif_clave_movil")}</Pie>
          <Text selectable style={[styles.secreto, { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}>
            {actual.secreto.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ")}
          </Text>
          <View style={{ gap: 8 }}>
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
              secundario
              texto={t("app_dos_pasos_copiar_clave")}
              onPress={() => void Share.share({ message: actual.secreto.replace(/\s/g, "") })}
            />
          </View>
        </View>
      ) : null}

      {actual && actual.paso !== "hecho" ? (
        <View style={{ gap: 10 }}>
          <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>
            {actual.paso === "alta" ? t("account_verif_paso2") : t("account_verif_codigo_cab")}
          </Text>
          <View style={styles.seis}>
            {Array.from({ length: LONGITUD_CODIGO }, (_, i) => (
              <View key={i} style={[styles.cifra, { backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}>
                <Text style={{ color: color.ink, fontSize: 22, fontWeight: "600" }}>{codigo[i] ?? ""}</Text>
              </View>
            ))}
            <TextInput
              value={codigo}
              onChangeText={(v) => { setCodigo(v.replace(/\D/g, "").slice(0, LONGITUD_CODIGO)); setError(null); }}
              keyboardType="number-pad"
              maxLength={LONGITUD_CODIGO}
              textContentType="oneTimeCode"
              caretHidden
              accessibilityLabel={t("account_verif_codigo_cab")}
              style={styles.entrada}
            />
          </View>
          {error ? <Pie mal>{error}</Pie> : null}
          <Boton texto={t("account_verificar")} onPress={() => verificar.mutate(actual.factorId)} deshabilitado={!puede} />
        </View>
      ) : null}
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  seis: { flexDirection: "row", gap: 6 },
  cifra: { flex: 1, height: 52, alignItems: "center", justifyContent: "center" },
  entrada: { ...StyleSheet.absoluteFill, color: "transparent" },
  qr: { alignSelf: "center", padding: 16 },
  secreto: { padding: 14, fontSize: 17, fontVariant: ["tabular-nums"], textAlign: "center", letterSpacing: 1 },
  caja: { paddingHorizontal: 14, minHeight: 52, justifyContent: "center" },
  campo: { fontSize: 22, letterSpacing: 6, textAlign: "center", paddingVertical: 12 },
});
