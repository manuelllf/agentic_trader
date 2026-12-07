import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Stack, useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { BotonCabecera } from "@/compartido/ui/BotonCabecera";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";

type Accion = { texto: string; onPress: () => void; desactivada?: boolean };

type Props = {
  titulo: string;
  /** Acción de texto a la derecha (Guardar, Cambiar…). Se desactiva con `desactivada`. */
  accion?: Accion;
  /** Control de la derecha a medida (un icono, la campana…). Tiene prioridad sobre `accion`. */
  derecha?: ReactNode;
  children: ReactNode;
  /** Las páginas con pestañas abajo dejan sitio para la barra. */
  conBarra?: boolean;
  /** Hoja: «Listo» a la derecha, que cierra. */
  hoja?: boolean;
  /** El título de la barra solo aparece al bajar, cuando la cabeza de la página ya no se ve (maqueta de la ficha). */
  tituloAlBajar?: boolean;
  /** Color de halo superior (p. ej. el color principal del escudo en la Ficha). */
  haloColor?: string;
};

// A partir de aquí la cabeza de la página (escudo y nombre) ya ha pasado por debajo de la barra.
const UMBRAL_TITULO = 56;

/**
 * Pantalla de detalle, con el patrón de la maqueta («cabecera centrada»): título pequeño en el centro,
 * atrás a la izquierda y acciones a la derecha.
 * iOS: cabecera nativa de la pila; el atrás es el círculo de Liquid Glass del sistema (como la maqueta).
 * Android: barra propia con el atrás circular y sólido.
 */
export function PaginaDetalle({ titulo, accion, derecha, children, conBarra = false, hoja = false, tituloAlBajar = false, haloColor }: Props) {
  const { color } = useTema();
  const t = useTranslations();
  const router = useRouter();
  const zona = useSafeAreaInsets();
  // Solo cambia al cruzar el umbral: un render por cruce, no por fotograma.
  const [bajado, setBajado] = useState(false);
  const verTitulo = !tituloAlBajar || bajado;
  const alDesplazar = tituloAlBajar
    ? (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        const abajo = e.nativeEvent.contentOffset.y > UMBRAL_TITULO;
        if (abajo !== bajado) setBajado(abajo);
      }
    : undefined;
  // Hojas (maqueta): ✕ para cerrar a la izquierda y la acción en cápsula de acento; sin acción, ✓ para terminar.
  const control = useMemo(
    () =>
      derecha ?? (hoja
        ? (accion ? <TextoAccion accion={accion} capsula /> : <ListoHoja onPress={() => router.back()} />)
        : accion ? <TextoAccion accion={accion} /> : undefined),
    [derecha, hoja, accion, router],
  );
  const cerrarHoja = useMemo(
    () => (hoja && accion ? <CerrarHoja onPress={() => router.back()} /> : undefined),
    [hoja, accion, router],
  );
  const hayControl = control !== undefined;
  const hayCerrar = cerrarHoja !== undefined;
  const renderDerecha = useCallback(() => control, [control]);
  const renderIzquierda = useCallback(() => cerrarHoja, [cerrarHoja]);

  if (Platform.OS === "android") {
    return (
      <View style={[styles.raiz, { backgroundColor: color.bg }]}>
        {!hoja && <HaloAmbiental colorHex={haloColor} intenso={Boolean(haloColor)} />}
        <Stack.Screen options={{ headerShown: false, title: titulo }} />
        <View style={[styles.barra, { paddingTop: zona.top }]}>
          <View style={styles.fila}>
            <View style={styles.lado}>
              {hoja ? cerrarHoja : (
                <BotonCabecera etiqueta={t("account_volver_aria")} alPulsar={() => router.back()}>
                  <Svg width={22} height={22} viewBox="0 0 24 24">
                    <Path d="M15 5l-7 7 7 7" fill="none" stroke={color.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </Svg>
                </BotonCabecera>
              )}
            </View>
            <Text accessibilityRole="header" numberOfLines={1} style={[styles.titulo, { color: color.ink, opacity: verTitulo ? 1 : 0 }]}>{titulo}</Text>
            <View style={styles.ladoDerecho}>{control}</View>
          </View>
        </View>
        <ScrollView
          onScroll={alDesplazar}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.pagina, { paddingBottom: (conBarra ? 110 : 0) + zona.bottom + 24 }]}
        >
          {children}
        </ScrollView>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackButtonDisplayMode: "minimal",
          title: verTitulo ? titulo : "",
          headerLargeTitle: false,
          headerTintColor: color.accent,
          headerTitleStyle: { color: color.ink },
          headerRight: hayControl ? renderDerecha : undefined,
          headerLeft: hayCerrar ? renderIzquierda : undefined,
        }}
      />
      <View style={[styles.raiz, { backgroundColor: color.bg }]}>
        {!hoja && <HaloAmbiental colorHex={haloColor} intenso={Boolean(haloColor)} />}
        <ScrollView
          onScroll={alDesplazar}
          scrollEventThrottle={32}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.pagina, { paddingBottom: (conBarra ? 110 : 0) + zona.bottom + 24 }]}
        >
          {children}
        </ScrollView>
      </View>
    </>
  );
}

/** Listo de una hoja (maqueta `.hoja-liga-acc.der.ico`): círculo de acento de 40 con el visto encima. */
function ListoHoja({ onPress }: { onPress: () => void }) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("builder_listo")}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.listo, { backgroundColor: color.accent, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
    >
      <Svg width={18} height={18} viewBox="0 0 24 24">
        <Path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke={color.onAccent} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Pressable>
  );
}

/** Cerrar una hoja (maqueta `.hoja-liga-acc.ico`): círculo de 40 con la ✕, sobre el cristal o la superficie. */
function CerrarHoja({ onPress }: { onPress: () => void }) {
  const t = useTranslations();
  const { color, esquema } = useTema();
  const fondo = Platform.OS === "android" ? color.surface2 : esquema === "oscuro" ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.06)";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("app_mias_menu_cancelar")}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.listo, { backgroundColor: fondo, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
    >
      <Svg width={16} height={16} viewBox="0 0 24 24">
        <Path d="M6 6l12 12M18 6 6 18" fill="none" stroke={color.ink} strokeWidth={2.4} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
}

/**
 * Acción de texto de la cabecera. En hojas (`capsula`) y en Android, cápsula de acento como en la maqueta;
 * en una página de iOS, el texto en acento.
 */
function TextoAccion({ accion, capsula = false }: { accion: Accion; capsula?: boolean }) {
  const { color } = useTema();
  const enCapsula = capsula || Platform.OS === "android";
  const activo = !accion.desactivada;
  const tinta = enCapsula ? color.onAccent : activo ? color.accent : color.muted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !activo }}
      onPress={activo ? accion.onPress : undefined}
      hitSlop={8}
      style={enCapsula ? [styles.pildora, { backgroundColor: color.accent, opacity: activo ? 1 : 0.35 }] : undefined}
    >
      <Text numberOfLines={1} style={{ color: tinta, fontSize: enCapsula ? 16 : 17, fontWeight: "600" }}>
        {accion.texto}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  barra: { zIndex: 2 },
  fila: { height: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: 16 },
  lado: { width: 56, height: 44, justifyContent: "center" },
  ladoDerecho: { minWidth: 56, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 },
  titulo: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "600" },
  // Margen de página de la maqueta: 16 a cada lado.
  pagina: { paddingHorizontal: 16, paddingTop: 8, gap: 16 },
  pildora: { minHeight: 40, paddingHorizontal: 16, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  listo: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});

