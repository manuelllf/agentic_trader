import { useState, type ComponentProps } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { APPLE_ACTIVO, GOOGLE_ACTIVO } from "../modelo/proveedores";

const ANDROID = Platform.OS === "android";

type Ojo = { visible: boolean; onPress: () => void; etiqueta: string };

/** Campo de entrada de Acceso (`.cam`): fondo `surface2`, radio 14, alto 50 y borde petróleo al enfocar. */
export function CampoAcceso({ ojo, style, onFocus, onBlur, ...resto }: ComponentProps<typeof TextInput> & { ojo?: Ojo }) {
  const { color } = useTema();
  const [foco, setFoco] = useState(false);
  return (
    <View style={[styles.caja, { backgroundColor: color.surface2, borderColor: foco ? color.accent : "transparent" }]}>
      <TextInput
        placeholderTextColor={color.muted}
        autoCapitalize="none"
        autoCorrect={false}
        {...resto}
        onFocus={(e) => {
          setFoco(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFoco(false);
          onBlur?.(e);
        }}
        style={[styles.input, { color: color.ink }, style]}
      />
      {ojo ? (
        <Pressable accessibilityRole="button" accessibilityLabel={ojo.etiqueta} onPress={ojo.onPress} hitSlop={8} style={styles.ojo}>
          <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color.muted} strokeWidth={1.7}>
            <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <Path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
            {ojo.visible ? <Path d="m3 3 18 18" /> : null}
          </Svg>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Botones sociales: Apple nativo (`expo-apple-authentication`) en iOS y Google con su marca. */
export function BotonesSociales({
  ocupado,
  onApple,
  onGoogle,
}: {
  ocupado: boolean;
  onApple: () => void;
  onGoogle: () => void;
}) {
  const t = useTranslations();
  const { color, esquema } = useTema();
  if (!APPLE_ACTIVO && !GOOGLE_ACTIVO) return null;

  return (
    <View style={styles.sociales}>
      {APPLE_ACTIVO && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={
            esquema === "oscuro"
              ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
              : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
          }
          cornerRadius={25}
          style={[styles.apple, ocupado && { opacity: 0.5 }]}
          onPress={() => {
            if (!ocupado) onApple();
          }}
        />
      )}
      {GOOGLE_ACTIVO && (
        <View style={[styles.marcoSocial, { backgroundColor: color.surface2 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: ocupado }}
            disabled={ocupado}
            onPress={onGoogle}
            android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
            style={({ pressed }) => [
              styles.google,
              { opacity: ocupado ? 0.5 : !ANDROID && pressed ? 0.7 : 1 },
            ]}
          >
            <LogoGoogle />
            <Text style={[styles.googleTexto, { color: color.ink }]}>{t("auth_continuar_google")}</Text>
          </Pressable>
        </View>
      )}
      <Text style={[styles.separador, { color: color.muted }]}>{t("auth_o")}</Text>
    </View>
  );
}

/** Casilla redonda de aceptación legal (`.f.ss` con `.rad` en R42) con enlaces a Términos y Privacidad. */
export function CasillaLegal({
  marcada,
  onAlternar,
  texto,
}: {
  marcada: boolean;
  onAlternar: () => void;
  texto: string;
}) {
  const router = useRouter();
  const { color } = useTema();
  const partes = texto.split(/(<terms>.*?<\/terms>|<privacy>.*?<\/privacy>)/g).filter(Boolean);

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: marcada }}
      onPress={onAlternar}
      style={styles.casilla}
    >
      <View
        style={[
          styles.circulo,
          {
            borderColor: marcada ? color.accent : color.line2,
            borderWidth: marcada ? 7 : 2,
          },
        ]}
      />
      <Text style={[styles.legalTexto, { color: color.ink }]}>
        {partes.map((p, i) => {
          const terminos = /^<terms>(.*)<\/terms>$/.exec(p);
          const privacidad = /^<privacy>(.*)<\/privacy>$/.exec(p);
          if (terminos) {
            return (
              <Text
                key={i}
                accessibilityRole="link"
                onPress={() => router.push("/paginas/legal/terminos")}
                style={{ color: color.accent, fontWeight: "600" }}
              >
                {terminos[1]}
              </Text>
            );
          }
          if (privacidad) {
            return (
              <Text
                key={i}
                accessibilityRole="link"
                onPress={() => router.push("/paginas/legal/privacidad")}
                style={{ color: color.accent, fontWeight: "600" }}
              >
                {privacidad[1]}
              </Text>
            );
          }
          return <Text key={i}>{p}</Text>;
        })}
      </Text>
    </Pressable>
  );
}

/** Icono de cierre (`✕`) para la cabecera de Acceso. */
export function IconoCerrar({ color }: { color: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path d="M6 6l12 12M18 6 6 18" fill="none" stroke={color} strokeWidth={2.1} strokeLinecap="round" />
    </Svg>
  );
}

function LogoGoogle() {
  return (
    <Svg width={18} height={18} viewBox="0 0 18 18">
      <Path fill="#4285F4" d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8c-.2 1.1-.8 2-1.7 2.6v2.2h2.8c1.6-1.5 2.7-3.7 2.7-6.4z" />
      <Path fill="#34A853" d="M9 18c2.4 0 4.4-.8 5.9-2.2l-2.8-2.2c-.8.5-1.8.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8H1v2.3C2.5 15.9 5.5 18 9 18z" />
      <Path fill="#FBBC05" d="M3.9 10.7c-.2-.5-.3-1.1-.3-1.7s.1-1.2.3-1.7V5H1C.4 6.2 0 7.6 0 9s.4 2.8 1 4l2.9-2.3z" />
      <Path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6C13.4.9 11.3 0 9 0 5.5 0 2.5 2.1 1 5l2.9 2.3C4.6 5.2 6.6 3.6 9 3.6z" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  caja: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 6,
  },
  input: { flex: 1, fontSize: 17, paddingVertical: 12 },
  ojo: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sociales: { gap: 10 },
  apple: { width: "100%", height: 50 },
  marcoSocial: { borderRadius: 25, overflow: "hidden" },
  google: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 50, paddingHorizontal: 20 },
  googleTexto: { fontSize: 17, fontWeight: "600" },
  separador: { textAlign: "center", fontSize: 15, marginVertical: 4 },
  casilla: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, paddingVertical: 6 },
  circulo: { width: 24, height: 24, borderRadius: 12, flexShrink: 0 },
  legalTexto: { flex: 1, fontSize: 15, lineHeight: 21 },
});
