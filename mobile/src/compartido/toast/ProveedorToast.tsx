import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

export type Aviso = { texto: string; deshacer?: () => void; duracionMs?: number; id?: string };

type Contexto = { mostrar: (aviso: Aviso) => void; ocultar: (id?: string) => void };
const ToastContexto = createContext<Contexto>({ mostrar: () => {}, ocultar: () => {} });

const DURACION_MS = 4000;
const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

/** Aviso breve en pastilla sobre la barra de pestañas: Liquid Glass en iOS 26+ y cápsula sólida en el resto. */
export function ProveedorToast({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const avisoRef = useRef<Aviso | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  const t = useTranslations();
  const [opacidad] = useState(() => new Animated.Value(0));

  const ocultar = useCallback(() => {
    if (temporizador.current) clearTimeout(temporizador.current);
    avisoRef.current = null;
    Animated.timing(opacidad, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setAviso(null));
  }, [opacidad]);

  const ocultarConId = useCallback((id?: string) => {
    if (id && avisoRef.current?.id !== id) return;
    ocultar();
  }, [ocultar]);

  const mostrar = useCallback((nuevo: Aviso) => {
    if (temporizador.current) clearTimeout(temporizador.current);
    avisoRef.current = nuevo;
    setAviso(nuevo);
    Animated.timing(opacidad, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    temporizador.current = setTimeout(ocultar, nuevo.duracionMs ?? DURACION_MS);
  }, [ocultar, opacidad]);

  const valor = useMemo(() => ({ mostrar, ocultar: ocultarConId }), [mostrar, ocultarConId]);
  const abajo = Math.max(100, zona.bottom + 84);

  const contenido = aviso ? (
    <>
      <Text style={[styles.texto, { color: VIDRIO ? color.ink : color.bg }]}>{aviso.texto}</Text>
      {aviso.deshacer && (
        <Pressable
          accessibilityRole="button"
          onPress={() => { aviso.deshacer?.(); ocultar(); }}
          hitSlop={8}
          style={styles.deshacer}
        >
          <Text style={[styles.deshacerTexto, { color: VIDRIO ? color.accent : color.bg }]}>{t("app_deshacer")}</Text>
        </Pressable>
      )}
    </>
  ) : null;

  return (
    <ToastContexto.Provider value={valor}>
      {children}
      {aviso && (
        <Animated.View
          accessibilityLiveRegion="polite"
          style={[
            styles.posicion,
            { bottom: abajo, opacity: opacidad },
            !VIDRIO && [styles.caja, { backgroundColor: color.ink }],
          ]}
        >
          {VIDRIO ? (
            <GlassView style={styles.caja} glassEffectStyle="regular" isInteractive>
              {contenido}
            </GlassView>
          ) : (
            contenido
          )}
        </Animated.View>
      )}
    </ToastContexto.Provider>
  );
}

export function useToast(): Contexto {
  return useContext(ToastContexto);
}

const styles = StyleSheet.create({
  posicion: { position: "absolute", left: 16, right: 16, zIndex: 80 },
  caja: {
    minHeight: 50,
    borderRadius: 25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 20,
    elevation: 6,
  },
  texto: { flex: 1, fontSize: 15, lineHeight: 20 },
  deshacer: { minHeight: 44, justifyContent: "center" },
  deshacerTexto: { fontSize: 15, fontWeight: "700" },
});
