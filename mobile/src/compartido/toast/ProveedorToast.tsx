import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, useWindowDimensions } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";

export type Aviso = { texto: string; deshacer?: () => void };

type Contexto = { mostrar: (aviso: Aviso) => void };
const ToastContexto = createContext<Contexto>({ mostrar: () => {} });

const DURACION_MS = 4000;

/** Un aviso breve abajo. Si trae «deshacer», el botón revierte la acción mientras siga visible. */
export function ProveedorToast({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { color, medidas } = useTema();
  const t = useTranslations();
  const { width } = useWindowDimensions();
  const [opacidad] = useState(() => new Animated.Value(0));

  const ocultar = useCallback(() => {
    if (temporizador.current) clearTimeout(temporizador.current);
    Animated.timing(opacidad, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setAviso(null));
  }, [opacidad]);

  const mostrar = useCallback((nuevo: Aviso) => {
    if (temporizador.current) clearTimeout(temporizador.current);
    setAviso(nuevo);
    Animated.timing(opacidad, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    temporizador.current = setTimeout(ocultar, DURACION_MS);
  }, [ocultar, opacidad]);

  const valor = useMemo(() => ({ mostrar }), [mostrar]);

  return (
    <ToastContexto.Provider value={valor}>
      {children}
      {aviso && (
        <Animated.View
          accessibilityLiveRegion="polite"
          style={[styles.caja, { backgroundColor: color.ink, maxWidth: Math.min(width - 32, 480), opacity: opacidad }]}
        >
          <Text style={[styles.texto, { color: color.bg, fontSize: medidas.controlFont }]}>{aviso.texto}</Text>
          {aviso.deshacer && (
            <Pressable
              accessibilityRole="button"
              onPress={() => { aviso.deshacer?.(); ocultar(); }}
              hitSlop={8}
              style={styles.deshacer}
            >
              <Text style={[styles.deshacerTexto, { color: color.bg }]}>{t("app_deshacer")}</Text>
            </Pressable>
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
  caja: { position: "absolute", bottom: 24, alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12 },
  texto: { flexShrink: 1 },
  deshacer: { minHeight: 44, justifyContent: "center" },
  deshacerTexto: { fontWeight: "600" },
});
