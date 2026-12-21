import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useYo } from "@/compartido/liga/datos";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { Boton } from "@/compartido/ui/Boton";
import { hapticaExito } from "@/compartido/ui/haptica";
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
  const [guardado, setGuardado] = useState(false);
  const [trazo, setTrazo] = useState(22);
  const [reducido, setReducido] = useState(false);
  const [pulso] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let vivo = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (vivo) setReducido(v); }).catch(() => {});
    return () => { vivo = false; };
  }, []);

  // Al terminar la marca, el aviso y la vuelta: el temporizador vive en el efecto, no en un ref.
  useEffect(() => {
    if (!guardado) return;
    const id = setTimeout(() => {
      aviso.mostrar({ texto: t("app_cuenta_guardado") });
      router.back();
    }, 400);
    return () => clearTimeout(id);
  }, [guardado, aviso, router, t]);

  const actual = yo.data?.alias ?? "";
  const texto = valor ?? actual;
  const limpio = aliasLimpio(texto);
  const puede = limpio !== "" && limpio !== actual && !cambiar.isPending;

  const guardar = () => {
    if (!puede || guardado) return;
    setError(null);
    cambiar.mutate(texto, {
      onSuccess: () => {
        hapticaExito();
        // La marca se dibuja y el anillo pulsa antes de volver: 400 ms como mucho, y ninguno si hay movimiento reducido.
        if (reducido) {
          aviso.mostrar({ texto: t("app_cuenta_guardado") });
          router.back();
          return;
        }
        setGuardado(true);
        const progreso = new Animated.Value(0);
        const oyente = progreso.addListener(({ value }) => setTrazo(22 * (1 - value)));
        Animated.timing(progreso, { toValue: 1, duration: 380, useNativeDriver: false }).start(() => progreso.removeListener(oyente));
        Animated.timing(pulso, { toValue: 1, duration: 400, useNativeDriver: true }).start();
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
          <View style={styles.botonCaja}>
            {guardado && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.anillo,
                  {
                    borderColor: color.accent,
                    opacity: pulso.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
                    transform: [{ scale: pulso.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1.06] }) }],
                  },
                ]}
              />
            )}
            <Boton
              texto={cambiar.isPending ? t("account_guardando") : t("account_guardar")}
              onPress={guardar}
              deshabilitado={!puede}
              icono={
                guardado ? (
                  <Svg width={22} height={22} viewBox="0 0 24 24">
                    <Path
                      d="m5 12.5 4.5 4.5L19 7.5"
                      fill="none"
                      stroke={color.btnInk}
                      strokeWidth={2.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={22}
                      strokeDashoffset={trazo}
                    />
                  </Svg>
                ) : undefined
              }
            />
          </View>
        </View>
      </View>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 8 },
  mini: { fontSize: 13, lineHeight: 18, paddingHorizontal: 2 },
  accion: { marginTop: 10 },
  botonCaja: { position: "relative" },
  anillo: { position: "absolute", inset: -4, borderRadius: 29, borderWidth: 2 },
  borrar: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  limpiar: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
});
