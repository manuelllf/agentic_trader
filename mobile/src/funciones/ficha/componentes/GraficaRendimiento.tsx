import { useMemo, useState } from "react";
import { PanResponder, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Line, Path, Text as SvgText } from "react-native-svg";
import { useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import { Segmento } from "@/compartido/ui/Segmento";
import { PERIODOS, indiceCercano, periodosDisponibles, ventana, type Periodo } from "../modelo/grafica";
import type { PuntoSerie } from "../modelo/tipos";

const ALTO = 200;
const ARRIBA = 14;
const ABAJO = 22;
const DER = 46;

const ETIQUETAS: Record<Periodo, string> = {
  dia: "strategies_period_day",
  semana: "strategies_period_week",
  mes: "strategies_period_month",
  jornada: "strategies_period_round",
  total: "strategies_period_total",
};

const ULTIMO: Record<Periodo, string> = {
  dia: "ficha_ult_dia",
  semana: "ficha_ult_semana",
  mes: "ficha_ult_mes",
  jornada: "ficha_ult_jornada",
  total: "ficha_desde_inicio",
};

const aFecha = (dia: string) => new Date(`${dia}T00:00:00Z`);

/** Gráfica interactiva Estrategia vs S&P 500 con selector de periodo y cursor táctil (paridad con web y maqueta). */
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

  const anchoUtil = Math.max(120, ancho - DER);

  const gesto = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: (_, g) => Math.abs(g.dy) > Math.abs(g.dx) && Math.abs(g.dy) > 8,
        onPanResponderGrant: (e) => {
          const siguiente = indiceCercano(e.nativeEvent.locationX, 0, anchoUtil, m);
          setCursor((prev) => {
            if (prev !== siguiente) hapticaSeleccion();
            return siguiente;
          });
        },
        onPanResponderMove: (e) => {
          const siguiente = indiceCercano(e.nativeEvent.locationX, 0, anchoUtil, m);
          setCursor((prev) => {
            if (prev !== siguiente) hapticaSeleccion();
            return siguiente;
          });
        },
        onPanResponderRelease: () => setCursor(null),
        onPanResponderTerminate: () => setCursor(null),
      }),
    [anchoUtil, m],
  );

  if (m < 2) {
    return <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{t("strategies_chart_insufficient_data")}</Text>;
  }

  const opciones = PERIODOS.filter((p) => disponibles[p]).map((p) => ({ valor: p, texto: t(ETIQUETAS[p]) }));
  const ee = puntos.map((p) => p.estrategia);
  const ss = puntos.map((p) => p.sp500);
  const lo = Math.min(...ee, ...ss, 0);
  const hi = Math.max(...ee, ...ss, 0);
  const paso = (hi - lo) / 3 || 1;
  const x = (k: number) => (k / (m - 1)) * anchoUtil;
  const y = (v: number) => ARRIBA + (1 - (v - lo) / (hi - lo || 1)) * (ALTO - ARRIBA - ABAJO);
  const linea = (vs: number[]) =>
    vs.map((v, k) => `${k && !puntos[k]?.salto ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join("");

  const i = cursor !== null && cursor < m ? cursor : m - 1;
  const puntoActual = puntos[i]!;
  const ei = ee[i] ?? 0;
  const si = ss[i] ?? 0;
  const d = ei - si;
  const clase = claseSigno(d);
  const colorDif = clase === "up" ? color.good : clase === "dn" ? color.bad : color.muted;
  const ejeX = [0, Math.floor((m - 1) / 2), m - 1];
  const lineas = [0, 1, 2, 3].map((k) => lo + paso * k);

  return (
    <View style={styles.bloque}>
      <View style={styles.cab}>
        <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>
          {cursor !== null ? dia(puntoActual.dia) : t(ULTIMO[activo])}
        </Text>
        <Text style={{ color: color.ink2, fontSize: 15, lineHeight: 20, fontVariant: ["tabular-nums"] }}>
          {t.rich("ficha_graf_linea", {
            strategy: porcentaje(ei, 1, locale),
            sp: porcentaje(si, 1, locale),
            diff: `${signo(d, 1, locale)}\u00A0pp`,
            b: (chunks) => <Text style={{ color: color.ink, fontWeight: "700" }}>{chunks}</Text>,
            dif: (chunks) => <Text style={{ color: colorDif, fontWeight: "600" }}>{chunks}</Text>,
          })}
        </Text>
      </View>

      <View
        onLayout={(e) => setAncho(Math.max(240, e.nativeEvent.layout.width))}
        style={styles.lienzo}
        accessible
        accessibilityRole="image"
        accessibilityLabel={t("strategies_chart_aria")}
        {...gesto.panHandlers}
      >
        <Svg width={ancho} height={ALTO}>
          {lineas.map((v, k) => (
            <G key={k}>
              <Line x1={0} x2={anchoUtil} y1={y(v)} y2={y(v)} stroke={color.line} strokeWidth={1} />
              <SvgText x={anchoUtil + 6} y={y(v) + 4} fontSize={11} fill={color.muted}>
                {porcentaje(v, 1, locale)}
              </SvgText>
            </G>
          ))}
          {ejeX.map((k, q) => (
            <SvgText
              key={q}
              x={x(k)}
              y={ALTO - 4}
              fontSize={11}
              fill={color.muted}
              textAnchor={q === 0 ? "start" : q === 2 ? "end" : "middle"}
            >
              {dia(puntos[k]!.dia)}
            </SvgText>
          ))}
          <Path d={linea(ss)} fill="none" stroke={color.muted} strokeWidth={1.5} strokeDasharray="4 4" />
          <Path d={linea(ee)} fill="none" stroke={color.ink} strokeWidth={2} strokeLinejoin="round" />
          {cursor !== null && <Line x1={x(i)} x2={x(i)} y1={ARRIBA - 6} y2={ALTO - ABAJO} stroke={color.line2} strokeWidth={1} />}
          <Circle cx={x(i)} cy={y(si)} r={3.5} fill={color.muted} />
          <Circle cx={x(i)} cy={y(ei)} r={4.5} fill={color.ink} stroke={color.bg} strokeWidth={2} />
        </Svg>
      </View>

      {opciones.length > 1 && (
        <Segmento
          compacto
          opciones={opciones}
          valor={activo}
          alElegir={(p: Periodo) => {
            setPeriodo(p);
            setCursor(null);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 10 },
  cab: { gap: 2 },
  lienzo: { width: "100%", height: ALTO },
});
