import { useMemo } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";
import type { AccionCabecera } from "@/compartido/ui/accionCabecera";
import { AccionesAndroid, elementosBarraIos } from "@/compartido/ui/barraNativa";

type Props = {
  dentro: boolean;
  puedeCrear: boolean;
  sinLeer: number;
  alUnirme: () => void;
  alCrear: () => void;
  alAbrirAvisos: () => void;
  alEntrar: () => void;
};

const IOS = Platform.OS === "ios";
const VIDRIO = IOS && isLiquidGlassAvailable();

/** Cabecera de Privadas: barra nativa con Liquid Glass en iOS y barra M3 centrada en Android. */
export function CabeceraPrivadas({
  dentro,
  puedeCrear,
  sinLeer,
  alUnirme,
  alCrear,
  alAbrirAvisos,
  alEntrar,
}: Props) {
  const { color } = useTema();
  const t = useTranslations();
  const zona = useSafeAreaInsets();

  const acciones = useMemo<AccionCabecera[]>(() => {
    if (!dentro) {
      return [
        {
          clave: "entrar",
          etiqueta: t("auth_entrar"),
          sf: "person.circle",
          texto: true,
          onPress: alEntrar,
          icono: () => null,
        },
      ];
    }
    const menu: AccionHoja[] = [
      { texto: t("app_privadas_unirme_menu"), sf: "person.badge.plus", onPress: alUnirme },
      ...(puedeCrear
        ? [{ texto: t("app_privadas_crear_menu"), sf: "plus" as const, onPress: alCrear }]
        : []),
    ];
    return [
      {
        clave: "anadir",
        etiqueta: t("app_privadas_menu"),
        sf: "plus",
        menu,
        icono: (tinta) => (
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d="M12 5v14M5 12h14" fill="none" stroke={tinta} strokeWidth={2} strokeLinecap="round" />
          </Svg>
        ),
      },
      {
        clave: "avisos",
        etiqueta: sinLeer > 0 ? t("app_avisos_sin_leer", { count: sinLeer }) : t("app_avisos"),
        sf: "bell",
        aviso: sinLeer > 0,
        onPress: alAbrirAvisos,
        icono: (tinta) => (
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path
              d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9ZM10 20a2 2 0 0 0 4 0"
              fill="none"
              stroke={tinta}
              strokeWidth={1.9}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        ),
      },
    ];
  }, [dentro, puedeCrear, sinLeer, t, alUnirme, alCrear, alAbrirAvisos, alEntrar]);

  if (IOS) {
    return (
      <>
        <Stack.Header
          transparent={VIDRIO}
          style={
            VIDRIO
              ? { color: color.accent, shadowColor: "transparent" }
              : { color: color.accent, backgroundColor: color.bg, shadowColor: "transparent" }
          }
        />
        <Stack.Title style={{ color: color.ink }}>{t("app_privadas_titulo")}</Stack.Title>
        <Stack.Toolbar placement="right">{elementosBarraIos(acciones, color)}</Stack.Toolbar>
        <View style={{ paddingTop: VIDRIO ? zona.top + 52 : 6 }} />
      </>
    );
  }

  return (
    <View style={{ paddingTop: zona.top + 8 }}>
      <View style={styles.fila}>
        <View style={styles.lado} />
        <View style={styles.centro} pointerEvents="none">
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.titulo, { color: color.ink }]}>
            {t("app_privadas_titulo")}
          </Text>
        </View>
        <View style={[styles.lado, styles.derecha]}>
          <AccionesAndroid acciones={acciones} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fila: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  lado: { minWidth: 44, height: 44, flexDirection: "row", alignItems: "center" },
  derecha: { justifyContent: "flex-end", gap: 8, marginLeft: "auto" },
  centro: {
    position: "absolute",
    left: 112,
    right: 112,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  titulo: { fontSize: 17, lineHeight: 22, fontWeight: "600", textAlign: "center" },
});
