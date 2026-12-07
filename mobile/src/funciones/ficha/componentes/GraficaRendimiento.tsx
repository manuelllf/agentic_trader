import { useMemo, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { PERIODOS, indiceCercano, periodosDisponibles, ventana, type Periodo } from "../modelo/grafica";
import type { PuntoSerie } from "../modelo/tipos";

const ALTO = 196;
const PAD_Y = 8;

const ETIQUETAS: Record<Periodo, string> = {
  dia: "strategies_period_day",
  semana: "strategies_period_week",
  mes: "strategies_period_month",
  jornada: "strategies_period_round",
  total: "strategies_period_total",
};

const aFecha = (dia: string) => new Date(`${dia}T00:00:00Z`);

/** Gráfica interactiva Estrategia vs S&P 500 (maqueta R19): trazo limpio, cursor táctil y selector de periodo. */
export function GraficaRendimiento({ serie, locale }: { serie: PuntoSerie[]; locale: "es" | "en" }) {
  const t = useTranslations();
  const { color } = useTema();
  const [ancho, setAncho] = useState(320);
  const [periodo, setPeriodo] = useState<Periodo>("total");
  const [cursor, setCursor] = useState<number | null>(null);

  const disponibles = useMemo(() => periodosDisponibles(serie), [serie]);
  const activo: Periodo = disponibles[periodo] ? periodo : "total";
  const puntos = useMemo(() => ventana(serie, activo), [serie, activo]);
  const m = puntos.length;

  const corta = useMemo(
    () => new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-ES", { day: "numeric", month: "short", timeZone: "UTC" }),
    [locale],
  );
  const dia = (iso: string) => corta.format(aFecha(iso)).replace(/\.$/, "");

  const gesto = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: (_, g) => Math.abs(g.dy) > Math.abs(g.dx) && Math.abs(g.dy) > 8,
        onPanResponderGrant: (e) => {
          const siguiente = indiceCercano(e.nativeEvent.locationX, 0, ancho, m);
          setCursor((prev) => {
            if (prev !== siguiente) hapticaSeleccion();
            return siguiente;
          });
        },
        onPanResponderMove: (e) => {
          const siguiente = indiceCercano(e.nativeEvent.locationX, 0, ancho, m);
          setCursor((prev) => {
            if (prev !== siguiente) hapticaSeleccion();
            return siguiente;
          });
        },
        onPanResponderRelease: () => setCursor(null),
        onPanResponderTerminate: () => setCursor(null),
      }),
    [ancho, m],
  );

  if (m < 2) {
    return <Text style={[styles.vacio, { color: color.muted }]}>{t("strategies_chart_insufficient_data")}</Text>;
  }

  const opciones = PERIODOS.filter((p) => disponibles[p]);
  const ee = puntos.map((p) => p.estrategia);
  const ss = puntos.map((p) => p.sp500);
  const lo = Math.min(...ee, ...ss, 0);
  const hi = Math.max(...ee, ...ss, 0);
  const x = (k: number) => (k / (m - 1)) * ancho;
  const y = (v: number) => PAD_Y + (1 - (v - lo) / (hi - lo || 1)) * (ALTO - PAD_Y * 2);
  const linea = (vs: number[]) =>
    vs.map((v, k) => `${k && !puntos[k]?.salto ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join("");

  const i = cursor !== null && cursor < m ? cursor : m - 1;
  const puntoActual = puntos[i]!;
  const ei = ee[i] ?? 0;
  const si = ss[i] ?? 0;
  const d = ei - si;
  const clase = claseSigno(d);
  const colorDif = clase === "up" ? color.good : clase === "dn" ? color.bad : color.muted;

  return (
    <View style={styles.bloque}>
      <View style={styles.cab}>
        {cursor !== null && (
          <Text style={[styles.fecha, { color: color.muted }]}>{dia(puntoActual.dia)}</Text>
        )}
        <Text style={[styles.lectura, { color: color.ink2 }]}>
          {t.rich("app_ficha_graf_lectura", {
            estrategia: porcentaje(ei, 1, locale),
            sp: porcentaje(si, 1, locale),
            diferencia: signo(d, 1, locale),
            b: (chunks) => <Text style={{ color: color.ink, fontWeight: "700" }}>{chunks}</Text>,
            dif: (chunks) => <Text style={{ color: colorDif, fontWeight: "700" }}>{chunks}</Text>,
          })}
        </Text>
      </View>

      <View
        onLayout={(e) => setAncho(Math.max(200, e.nativeEvent.layout.width))}
        style={styles.lienzo}
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("strategies_chart_aria")}
        {...gesto.panHandlers}
      >
        <Svg width={ancho} height={ALTO}>
          <Line x1={0} x2={ancho} y1={y(0)} y2={y(0)} stroke={color.line2} strokeWidth={1} />
          <Path d={linea(ss)} fill="none" stroke={color.muted} strokeWidth={1.5} strokeDasharray="4 4" />
          <Path d={linea(ee)} fill="none" stroke={color.ink} strokeWidth={2.2} strokeLinejoin="round" />
          {cursor !== null && <Line x1={x(i)} x2={x(i)} y1={0} y2={ALTO} stroke={color.ink2} strokeWidth={1} opacity={0.6} />}
          <Circle cx={x(i)} cy={y(ei)} r={5} fill={color.ink} stroke={color.bg} strokeWidth={3} />
        </Svg>
      </View>

      {opciones.length > 1 && (
        <View style={styles.periodos} accessibilityRole="tablist">
          {opciones.map((p) => {
            const seleccionado = p === activo;
            return (
              <Pressable
                key={p}
                accessibilityRole="tab"
                accessibilityState={{ selected: seleccionado }}
                onPress={() => {
                  setPeriodo(p);
                  setCursor(null);
                }}
                style={[styles.botonPeriodo, seleccionado && { backgroundColor: color.surface2 }]}
              >
                <Text style={[styles.textoPeriodo, { color: seleccionado ? color.ink : color.muted }]}>
                  {t(ETIQUETAS[p])}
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
  bloque: { gap: 8 },
  cab: { gap: 2 },
  fecha: { fontSize: 13, lineHeight: 18 },
  lectura: { fontSize: 15, lineHeight: 20, fontVariant: ["tabular-nums"] },
  vacio: { fontSize: 15, lineHeight: 20 },
  lienzo: { width: "100%", height: ALTO, marginVertical: 4 },
  periodos: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  botonPeriodo: { minWidth: 52, minHeight: 36, paddingHorizontal: 10, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  textoPeriodo: { fontSize: 14, fontWeight: "600" },
});
