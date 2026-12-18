import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { ErrorApi, errorDeApi, useApi } from "@/compartido/api/Api";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { comentarioListo } from "../modelo/cuenta";

type Props = { visible: boolean; onCerrar: () => void };

type RespuestaComentario = { data?: unknown; error?: unknown; response: Response };
type ClienteComentarios = {
  POST: (ruta: string, init: { body: { texto: string } }) => Promise<RespuestaComentario>;
};

const ANDROID = Platform.OS === "android";

/** Hoja «Enviar comentarios»: texto libre, Cancelar/Enviar, error en línea y pie de privacidad. */
export function HojaComentarios({ visible, onCerrar }: Props) {
  const t = useTranslations();
  const api = useApi();
  const aviso = useToast();
  const { color, esquema } = useTema();
  const zona = useSafeAreaInsets();
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mal, setMal] = useState(false);
  const [foco, setFoco] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const fondoVelo = esquema === "oscuro" ? "rgba(0,0,0,0.55)" : "rgba(10,20,20,0.35)";

  const cerrar = () => {
    if (enviando) return;
    setTexto("");
    setError(null);
    setMal(false);
    setFoco(false);
    onCerrar();
  };

  const escribir = (valor: string) => {
    setTexto(valor);
    setError(null);
    setMal(false);
  };

  const enviar = async () => {
    if (enviando) return;
    const limpio = comentarioListo(texto);
    if (!limpio) {
      setMal(true);
      setError(t("account_comentario_vacio"));
      return;
    }
    setEnviando(true);
    setError(null);
    setMal(false);
    try {
      const cliente = api as unknown as ClienteComentarios;
      const res = await cliente.POST("/liga/yo/comentarios", { body: { texto: limpio } });
      if (!res.response.ok || res.error) throw errorDeApi(res.response.status, res.error);
      setTexto("");
      onCerrar();
      aviso.mostrar({ texto: t("account_comentario_enviado") });
    } catch (e) {
      const mensaje = e instanceof ErrorApi ? t("account_comentario_error") : e instanceof Error && e.message ? e.message : t("account_comentario_error");
      setError(mensaje);
    } finally {
      setEnviando(false);
    }
  };

  const bordeCampo = mal ? color.bad : foco ? color.accent : "transparent";

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={cerrar}>
      <KeyboardAvoidingView behavior={ANDROID ? "height" : "padding"} style={styles.raiz}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common_cancelar")}
          onPress={cerrar}
          style={[StyleSheet.absoluteFill, { backgroundColor: fondoVelo }]}
        />
        <View
          style={[
            styles.hoja,
            {
              backgroundColor: color.surface,
              paddingBottom: Math.max(16, zona.bottom + 8),
            },
          ]}
        >
          <View style={[styles.asa, { backgroundColor: color.line2 }]} />
          <View style={styles.cabecera}>
            <View style={styles.lado}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: enviando }}
                disabled={enviando}
                onPress={cerrar}
                hitSlop={8}
                style={styles.botonCab}
              >
                <Text style={[styles.accionTexto, { color: color.accent, opacity: enviando ? 0.35 : 1 }]}>
                  {t("common_cancelar")}
                </Text>
              </Pressable>
            </View>
            <Text accessibilityRole="header" numberOfLines={1} style={[styles.titulo, { color: color.ink }]}>
              {t("account_enviar_comentarios")}
            </Text>
            <View style={[styles.lado, styles.ladoDer]}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: enviando }}
                disabled={enviando}
                onPress={() => void enviar()}
                hitSlop={8}
                style={styles.botonCab}
              >
                <Text
                  style={[
                    styles.accionTexto,
                    styles.accionFuerte,
                    { color: color.accent, opacity: enviando ? 0.35 : 1 },
                  ]}
                >
                  {t("common_enviar")}
                </Text>
              </Pressable>
            </View>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.contenido}
          >
            <View
              style={[
                styles.campo,
                { backgroundColor: color.surface2, borderColor: bordeCampo },
              ]}
            >
              <TextInput
                value={texto}
                onChangeText={escribir}
                onFocus={() => setFoco(true)}
                onBlur={() => setFoco(false)}
                multiline
                editable={!enviando}
                autoFocus
                textAlignVertical="top"
                placeholder={t("account_comentario_ph")}
                placeholderTextColor={color.muted}
                accessibilityLabel={t("account_comentario_aria")}
                style={[styles.entrada, { color: color.ink }]}
              />
            </View>
            {error ? (
              <Text accessibilityLiveRegion="polite" style={[styles.error, { color: color.bad }]}>
                {error}
              </Text>
            ) : null}
            <Text style={[styles.pie, { color: color.muted }]}>{t("account_comentario_pie")}</Text>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1, justifyContent: "flex-end" },
  hoja: { maxHeight: "88%", borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden" },
  asa: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginTop: 8, marginBottom: 4 },
  cabecera: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingHorizontal: 16,
  },
  lado: { width: 90, alignItems: "flex-start" },
  ladoDer: { alignItems: "flex-end" },
  botonCab: { minHeight: 44, justifyContent: "center" },
  titulo: { flex: 1, textAlign: "center", fontSize: 17, lineHeight: 22, fontWeight: "600" },
  accionTexto: { fontSize: 17, lineHeight: 22 },
  accionFuerte: { fontWeight: "600" },
  contenido: { paddingHorizontal: 16, paddingBottom: 8, gap: 0 },
  campo: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 6,
    marginTop: 6,
  },
  entrada: {
    minHeight: 128,
    paddingVertical: 12,
    paddingHorizontal: 4,
    fontSize: 17,
    lineHeight: 24,
  },
  error: { marginTop: 10, marginHorizontal: 2, fontSize: 15, lineHeight: 20 },
  pie: { marginTop: 8, marginHorizontal: 4, fontSize: 13, lineHeight: 18 },
});
