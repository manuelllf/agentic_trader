import { useMemo } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import type { AccionCabecera } from "@/compartido/ui/accionCabecera";
import { elementosBarraIos } from "@/compartido/ui/barraNativa";
import { BotonCabecera } from "@/compartido/ui/BotonCabecera";
import { Campana } from "@/compartido/ui/Campana";
import { Segmento } from "@/compartido/ui/Segmento";
import type { FiltroMias } from "../modelo/tipos";
import type { VistaMias } from "../modelo/seguimiento";

type Props = {
  mostrarFiltro: boolean;
  filtro: FiltroMias;
  alCambiarFiltro: (f: FiltroMias) => void;
  mostrarVista: boolean;
  vista: VistaMias;
  alCambiarVista: (v: VistaMias) => void;
  mostrarAcciones: boolean;
  mostrarCrear: boolean;
  sinLeer: number;
  alCrear: () => void;
  alAbrirAvisos: () => void;
};

const IOS = Platform.OS === "ios";
const VIDRIO = IOS && isLiquidGlassAvailable();
const FILTROS: readonly [FiltroMias, string][] = [
  ["todas", "mias_filtro_todas"],
  ["apun", "mias_filtro_apun"],
  ["lista", "mias_filtro_lista"],
  ["borr", "mias_filtro_borr"],
];

const VISTAS: readonly [VistaMias, string][] = [
  ["estrategias", "seguimiento_vista_estrategias"],
  ["seguimiento", "seguimiento_vista_seguimiento"],
];

/** Cabecera de Mías: barra nativa y `Segmento` SwiftUI en iOS; cabecera propia y pista M3 en Android. */
export function CabeceraMias({
  mostrarFiltro,
  filtro,
  alCambiarFiltro,
  mostrarVista,
  vista,
  alCambiarVista,
  mostrarAcciones,
  mostrarCrear,
  sinLeer,
  alCrear,
  alAbrirAvisos,
}: Props) {
  const { color, esquema } = useTema();
  const t = useTranslations();
  const zona = useSafeAreaInsets();

  const opcionesFiltro = useMemo(
    () => FILTROS.map(([valor, clave]) => ({ valor, texto: t(clave) })),
    [t],
  );
  const opcionesVista = useMemo(
    () => VISTAS.map(([valor, clave]) => ({ valor, texto: t(clave) })),
    [t],
  );

  const etiquetaCrear = vista === "seguimiento" ? t("seguimiento_crear_aria") : t("app_mias_crear");

  const accionesIos = useMemo<AccionCabecera[]>(() => {
    const acciones: AccionCabecera[] = [];
    if (mostrarCrear) {
      acciones.push({
        clave: "crear",
        etiqueta: etiquetaCrear,
        sf: "plus",
        icono: () => null,
        onPress: alCrear,
      });
    }
    if (mostrarAcciones) {
      acciones.push({
        clave: "avisos",
        etiqueta: sinLeer > 0 ? t("app_avisos_sin_leer", { count: sinLeer }) : t("app_avisos"),
        sf: "bell",
        icono: () => null,
        onPress: alAbrirAvisos,
        aviso: sinLeer > 0,
      });
    }
    return acciones;
  }, [mostrarAcciones, mostrarCrear, t, alCrear, sinLeer, alAbrirAvisos, etiquetaCrear]);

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
        <Stack.Title style={{ color: color.ink }}>{t("mias_titulo")}</Stack.Title>
        {accionesIos.length > 0 ? (
          <Stack.Toolbar placement="right">{elementosBarraIos(accionesIos, color)}</Stack.Toolbar>
        ) : null}
        <View style={{ paddingTop: VIDRIO ? zona.top + 52 : 6 }}>
          {mostrarVista ? (
            <Segmento
              compacto
              opciones={opcionesVista}
              valor={vista}
              alElegir={alCambiarVista}
              estilo={mostrarFiltro ? styles.segmentoVistaConFiltro : styles.segmentoIos}
            />
          ) : null}
          {mostrarFiltro ? (
            <Segmento
              compacto
              opciones={opcionesFiltro}
              valor={filtro}
              alElegir={alCambiarFiltro}
              estilo={styles.segmentoIos}
            />
          ) : null}
        </View>
      </>
    );
  }

  const fondoPista =
    esquema === "oscuro" ? "rgba(243,244,244,0.09)" : "rgba(17,19,21,0.08)";

  const botonesDerecha = mostrarCrear || mostrarAcciones ? (
    <>
      {mostrarCrear ? (
        <BotonCabecera etiqueta={etiquetaCrear} alPulsar={alCrear}>
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path
              d="M12 5v14M5 12h14"
              fill="none"
              stroke={color.ink}
              strokeWidth={2}
              strokeLinecap="round"
            />
          </Svg>
        </BotonCabecera>
      ) : null}
      {mostrarAcciones ? <Campana sinLeer={sinLeer} alPulsar={alAbrirAvisos} /> : null}
    </>
  ) : null;

  return (
    <View style={{ paddingTop: zona.top + 8 }}>
      <View style={styles.fila}>
        <View style={styles.lado} />
        <View style={styles.centro} pointerEvents="none">
          <Text accessibilityRole="header" numberOfLines={1} style={[styles.titulo, { color: color.ink }]}>
            {t("mias_titulo")}
          </Text>
        </View>
        <View style={[styles.lado, styles.derecha]}>{botonesDerecha}</View>
      </View>

      {mostrarVista && (
        <View
          accessibilityRole="tablist"
          accessibilityLabel={t("seguimiento_vista_aria")}
          style={[styles.filtro, mostrarFiltro && styles.filtroConFiltro, { backgroundColor: fondoPista, borderRadius: 22 }]}
        >
          {VISTAS.map(([clave, claveTexto]) => {
            const activo = vista === clave;
            return (
              <Pressable
                key={clave}
                accessibilityRole="tab"
                accessibilityState={{ selected: activo }}
                onPress={() => alCambiarVista(clave)}
                style={[styles.opcion, { borderRadius: 19 }, activo && { backgroundColor: color.accentBg }]}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.opcionTexto, { color: activo ? color.ink : color.muted }]}
                >
                  {t(claveTexto)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {mostrarFiltro && (
        <View
          accessibilityRole="tablist"
          style={[styles.filtro, { backgroundColor: fondoPista, borderRadius: 22 }]}
        >
          {FILTROS.map(([clave, claveTexto]) => {
            const activo = filtro === clave;
            return (
              <Pressable
                key={clave}
                accessibilityRole="tab"
                accessibilityState={{ selected: activo }}
                onPress={() => alCambiarFiltro(clave)}
                style={[styles.opcion, { borderRadius: 19 }, activo && { backgroundColor: color.accentBg }]}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.opcionTexto, { color: activo ? color.ink : color.muted }]}
                >
                  {t(claveTexto)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  segmentoIos: { marginHorizontal: 16, marginTop: 2 },
  segmentoVistaConFiltro: { marginHorizontal: 16, marginTop: 2, marginBottom: 8 },
  filtroConFiltro: { marginBottom: 8 },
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
  filtro: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 2,
    padding: 3,
  },
  opcion: {
    flex: 1,
    minHeight: 34,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  opcionTexto: { fontSize: 14, fontWeight: "600", textAlign: "center" },
});
