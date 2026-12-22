import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack, useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionCabecera } from "@/compartido/ui/accionCabecera";
import { AccionesAndroid, elementosBarraIos } from "@/compartido/ui/barraNativa";
import { BotonCabecera } from "@/compartido/ui/BotonCabecera";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";

type Accion = { texto: string; onPress: () => void; desactivada?: boolean };

type Props = {
  titulo: string;
  /** Acciones declarativas de la barra: nativas en iOS y tonales M3 en Android. */
  acciones?: AccionCabecera[];
  /** Acción de texto a la derecha (Guardar, Cambiar…). Se desactiva con `desactivada`. */
  accion?: Accion;
  /** Control de la derecha a medida (compatibilidad mientras migran las pantallas). */
  derecha?: ReactNode;
  children: ReactNode;
  /** Las páginas con pestañas abajo dejan sitio para la barra. */
  conBarra?: boolean;
  /** Hoja: «Listo» a la derecha, que cierra. */
  hoja?: boolean;
  /** El título de la barra solo aparece al bajar, cuando la cabeza de la página ya no se ve. */
  tituloAlBajar?: boolean;
  /** Color de halo superior (p. ej. el color principal del escudo en la Ficha). */
  haloColor?: string;
  /** Tirar para refrescar, igual que en PaginaNivel. */
  refreshControl?: ComponentProps<typeof ScrollView>["refreshControl"];
};

// A partir de aquí la cabeza de la página (escudo y nombre) ya ha pasado por debajo de la barra.
const UMBRAL_TITULO = 56;
const IOS = Platform.OS === "ios";
const VIDRIO = IOS && isLiquidGlassAvailable();

/**
 * Pantalla de detalle o hoja `formSheet`.
 * iOS: barra de navegación nativa (`Stack.Header` + `Stack.Toolbar`) y fondo transparente en hojas iOS 26+.
 * Android: barra propia con el atrás circular y sólido.
 */
export function PaginaDetalle({
  titulo,
  acciones,
  accion,
  derecha,
  children,
  conBarra = false,
  hoja = false,
  tituloAlBajar = false,
  haloColor,
  refreshControl,
}: Props) {
  const { color } = useTema();
  const t = useTranslations();
  const router = useRouter();
  const zona = useSafeAreaInsets();
  const [bajado, setBajado] = useState(false);
  const verTitulo = !tituloAlBajar || bajado;
  const alDesplazar = tituloAlBajar
    ? (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        const abajo = e.nativeEvent.contentOffset.y > UMBRAL_TITULO;
        if (abajo !== bajado) setBajado(abajo);
      }
    : undefined;

  const tieneAcciones = Boolean(acciones && acciones.length > 0);

  const controlAndroid = useMemo(
    () =>
      tieneAcciones
        ? <AccionesAndroid acciones={acciones!} />
        : derecha ??
          (hoja
            ? accion
              ? <TextoAccion accion={accion} capsula />
              : <ListoHoja onPress={() => router.back()} />
            : accion
              ? <TextoAccion accion={accion} />
              : undefined),
    [tieneAcciones, acciones, derecha, hoja, accion, router],
  );
  const cerrarHojaAndroid = useMemo(
    () => (hoja && accion ? <CerrarHoja onPress={() => router.back()} /> : undefined),
    [hoja, accion, router],
  );

  if (!IOS) {
    return (
      <View style={[styles.raiz, { backgroundColor: color.bg }]}>
        {!hoja && <HaloAmbiental colorHex={haloColor} intenso={Boolean(haloColor)} />}
        <Stack.Screen options={{ headerShown: false, title: titulo }} />
        <View style={[styles.barra, { paddingTop: zona.top }]}>
          <View style={styles.fila}>
            <View style={styles.lado}>
              {hoja ? cerrarHojaAndroid : (
                <BotonCabecera etiqueta={t("account_volver_aria")} alPulsar={() => router.back()}>
                  <Svg width={22} height={22} viewBox="0 0 24 24">
                    <Path d="M15 5l-7 7 7 7" fill="none" stroke={color.ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </Svg>
                </BotonCabecera>
              )}
            </View>
            <Text accessibilityRole="header" numberOfLines={1} style={[styles.titulo, { color: color.ink, opacity: verTitulo ? 1 : 0 }]}>
              {titulo}
            </Text>
            <View style={styles.ladoDerecho}>{controlAndroid}</View>
          </View>
        </View>
        <ScrollView
          onScroll={alDesplazar}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
          contentContainerStyle={[styles.pagina, { paddingBottom: (conBarra ? 110 : 0) + zona.bottom + 24 }]}
        >
          {children}
        </ScrollView>
      </View>
    );
  }

  // En hojas iOS 26+ no ponemos fondo opaco para no tapar el cristal de UISheetPresentationController.
  const fondoRaiz = hoja && VIDRIO ? "transparent" : color.bg;

  return (
    <>
      <Stack.Screen options={{ headerBackButtonDisplayMode: "minimal", headerLargeTitle: false }} />
      <Stack.Header
        transparent={VIDRIO}
        style={
          VIDRIO
            ? { color: color.accent, shadowColor: "transparent" }
            : { color: color.accent, backgroundColor: color.bg, shadowColor: "transparent" }
        }
      />
      <Stack.Title style={{ color: color.ink }}>{verTitulo ? titulo : ""}</Stack.Title>

      {hoja && accion ? (
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.Button
            icon="xmark"
            tintColor={color.ink}
            accessibilityLabel={t("app_mias_menu_cancelar")}
            onPress={() => router.back()}
          />
        </Stack.Toolbar>
      ) : null}

      {tieneAcciones ? (
        <Stack.Toolbar placement="right">{elementosBarraIos(acciones!, color)}</Stack.Toolbar>
      ) : derecha ? (
        <Stack.Toolbar placement="right" asChild>
          <View style={styles.derechaLegado}>{derecha}</View>
        </Stack.Toolbar>
      ) : hoja ? (
        <Stack.Toolbar placement="right">
          {accion ? (
            <Stack.Toolbar.Button
              variant="prominent"
              tintColor={color.accent}
              disabled={accion.desactivada}
              onPress={accion.onPress}
            >
              {accion.texto}
            </Stack.Toolbar.Button>
          ) : (
            <Stack.Toolbar.Button
              variant="done"
              icon="checkmark"
              tintColor={color.accent}
              accessibilityLabel={t("builder_listo")}
              onPress={() => router.back()}
            />
          )}
        </Stack.Toolbar>
      ) : accion ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            tintColor={color.accent}
            disabled={accion.desactivada}
            onPress={accion.onPress}
          >
            {accion.texto}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}

      <View style={[styles.raiz, { backgroundColor: fondoRaiz }]}>
        {!hoja && <HaloAmbiental colorHex={haloColor} intenso={Boolean(haloColor)} />}
        <ScrollView
          onScroll={alDesplazar}
          scrollEventThrottle={32}
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          refreshControl={refreshControl}
          contentContainerStyle={[styles.pagina, { paddingBottom: (conBarra ? 110 : 0) + zona.bottom + 24 }]}
        >
          {children}
        </ScrollView>
      </View>
    </>
  );
}

/** Listo de una hoja en Android: círculo de acento de 40 con el visto encima. */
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

/** Cerrar una hoja en Android: círculo de 40 con la ✕. */
function CerrarHoja({ onPress }: { onPress: () => void }) {
  const t = useTranslations();
  const { color } = useTema();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("app_mias_menu_cancelar")}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.listo, { backgroundColor: color.surface2, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
    >
      <Svg width={16} height={16} viewBox="0 0 24 24">
        <Path d="M6 6l12 12M18 6 6 18" fill="none" stroke={color.ink} strokeWidth={2.4} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
}

/** Acción de texto de la cabecera en Android. */
function TextoAccion({ accion, capsula = false }: { accion: Accion; capsula?: boolean }) {
  const { color } = useTema();
  const activo = !accion.desactivada;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !activo }}
      onPress={activo ? accion.onPress : undefined}
      hitSlop={8}
      style={[styles.pildora, { backgroundColor: color.accent, opacity: activo ? 1 : 0.35 }]}
    >
      <Text numberOfLines={1} style={{ color: color.onAccent, fontSize: capsula ? 16 : 15, fontWeight: "600" }}>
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
  derechaLegado: { flexDirection: "row", alignItems: "center", gap: 8 },
  titulo: { flex: 1, textAlign: "center", fontSize: 17, fontWeight: "600" },
  pagina: { paddingHorizontal: 16, paddingTop: 8, gap: 16 },
  pildora: { minHeight: 40, paddingHorizontal: 16, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  listo: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
