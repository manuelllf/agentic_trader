import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Pie } from "@/compartido/ui/Pie";
import { Pildora, type Tono } from "@/compartido/ui/Pildora";
import { Vacio } from "@/compartido/ui/Vacio";
import { OBSERVACIONES_MINIMAS } from "../modelo/grafica";
import type { FichaApi, JornadaFicha, MercadoFicha, RendimientoFicha } from "../modelo/tipos";
import { GraficaRendimiento } from "./GraficaRendimiento";

type Dato = "vs" | "rent" | "puntos";
const DATOS: Dato[] = ["vs", "rent", "puntos"];
const ETIQUETA_DATO: Record<Dato, string> = {
  vs: "ficha_dato_vs",
  rent: "ficha_dato_rent",
  puntos: "ficha_dato_puntos",
};
const TONO: Record<"up" | "dn" | "fl", Tono> = { up: "bien", dn: "mal", fl: "neutro" };

const formatoNumero = (v: number, decimales: number, locale: "es" | "en") =>
  new Intl.NumberFormat(locale === "en" ? "en-US" : "es-ES", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(v);

const ratio = (v: number | null | undefined, locale: "es" | "en") =>
  v == null || !Number.isFinite(v) ? "-" : formatoNumero(v, 2, locale);

const fraccion = (v: number | null | undefined, locale: "es" | "en") =>
  v == null || !Number.isFinite(v) ? "-" : porcentaje(v * 100, 1, locale).replace(/^\+/, "");

/** Pestaña Resultados de la ficha: gráfica diaria, 8 métricas de riesgo y jornadas con píldora ciclable. */
export function ResultadosFicha({ ficha, locale }: { ficha: FichaApi; locale: "es" | "en" }) {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
  const [dato, setDato] = useState<Dato>("vs");
  const ciclar = () => setDato((d) => DATOS[(DATOS.indexOf(d) + 1) % DATOS.length] ?? "vs");

  const rendimiento = (ficha.rendimiento ?? null) as RendimientoFicha | null;
  const mercado = (ficha.mercado ?? null) as MercadoFicha | null;
  const serie = rendimiento?.serie ?? [];
  const conSerie = rendimiento != null && rendimiento.estado !== "privado" && rendimiento.estado !== "sin_datos" && serie.length > 0;

  const jornadas = [...ficha.jornadas].sort((a, b) => a.numero - b.numero);
  const resueltas = jornadas.filter((j) => j.rentabilidad !== null && j.rentabilidad !== undefined);
  const ultima = jornadas[jornadas.length - 1];
  const enJuego = ultima && (ultima.rentabilidad === null || ultima.rentabilidad === undefined) && mercado ? ultima : null;
  const puntosTotales = resueltas.reduce((suma, j) => suma + (j.puntos ?? 0), 0);

  const datoDe = (j: JornadaFicha): { texto: string; tono: Tono } => {
    const rent = j.rentabilidad == null ? null : Number(j.rentabilidad);
    const sp = j.sp500 == null ? null : Number(j.sp500);
    const vs = rent !== null && sp !== null ? rent - sp : null;
    if (dato === "puntos") return { texto: j.puntos != null ? t("strategies_points", { count: j.puntos }) : "-", tono: "neutro" };
    if (dato === "vs") return { texto: vs === null ? "-" : signo(vs, 1, locale), tono: vs === null ? "neutro" : TONO[claseSigno(vs)] };
    return { texto: rent === null ? "-" : porcentaje(rent, 1, locale), tono: vs === null ? "neutro" : TONO[claseSigno(vs)] };
  };

  let bloqueSerie = null;
  if (rendimiento?.estado === "privado") {
    bloqueSerie = <Pie>{t("strategies_daily_performance_private")}</Pie>;
  } else if (!conSerie) {
    bloqueSerie = <Pie>{t("strategies_daily_performance_empty")}</Pie>;
  } else {
    const metricas = rendimiento.metricas;
    const fin = serie[serie.length - 1]!;
    const pesos = ficha.posiciones.map((p) => Number(p.peso ?? 0));
    const hayCartera = pesos.length > 0;
    const efectivo = Math.max(0, 100 - pesos.reduce((a, p) => a + p, 0));
    const pocas = metricas != null && metricas.observaciones < OBSERVACIONES_MINIMAS;
    const datos: [string, string][] = [
      [t("ficha_total"), porcentaje(fin.estrategia, 1, locale)],
      ["S&P", porcentaje(fin.sp500, 1, locale)],
      [t("ficha_volatilidad"), fraccion(metricas?.volatilidad, locale)],
      [t("ficha_caida"), fraccion(metricas?.max_drawdown, locale)],
      ["Sharpe", ratio(metricas?.sharpe, locale)],
      ["Sortino", ratio(metricas?.sortino, locale)],
      [t("ficha_posiciones"), hayCartera || ficha.casa !== "omega" ? String(pesos.length) : "-"],
      [t("ficha_mayor_peso"), hayCartera ? `${formatoNumero(Math.max(...pesos), 1, locale)}\u00A0%` : "-"],
    ];

    bloqueSerie = (
      <View style={{ gap: 14 }}>
        <GraficaRendimiento serie={serie} locale={locale} />
        <View style={[styles.cuadricula, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
          {datos.map(([etiqueta, valor], idx) => (
            <View
              key={etiqueta}
              style={[
                styles.celdaMetrica,
                idx >= 2 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              ]}
            >
              <Text numberOfLines={1} style={{ color: color.muted, fontSize: 14, lineHeight: 20, flexShrink: 1 }}>{etiqueta}</Text>
              <Text numberOfLines={1} style={{ color: color.ink, fontSize: 15, lineHeight: 20, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
                {valor}
              </Text>
            </View>
          ))}
        </View>
        {(hayCartera || pocas) && (
          <Pie>
            {[
              hayCartera ? t("ficha_datos_pie", { cash: formatoNumero(efectivo, 1, locale) }) : null,
              pocas ? t("ficha_datos_pocos", { n: metricas.observaciones, min: OBSERVACIONES_MINIMAS }) : null,
            ]
              .filter(Boolean)
              .join(" ")}
          </Pie>
        )}
        {rendimiento.metodologia ? <Pie>{rendimiento.metodologia}</Pie> : null}
        {rendimiento.incompleta ? <Pie>{t("strategies_incomplete_series_note")}</Pie> : null}
      </View>
    );
  }

  return (
    <View style={{ gap: 16 }}>
      {bloqueSerie}

      {jornadas.length === 0 || (resueltas.length === 0 && !enJuego) ? (
        <Vacio titulo={t("strategies_no_round_results")} />
      ) : (
        <View style={{ gap: 8 }}>
          <View style={styles.cabLista}>
            <Text style={{ color: color.muted, fontSize: 13 }}>
              {t("ficha_jornadas_cab", { count: resueltas.length, points: puntosTotales })}
            </Text>
            <Pressable accessibilityRole="button" onPress={ciclar} hitSlop={8}>
              <Text style={{ color: color.accent, fontSize: 13, fontWeight: "600" }}>{t(ETIQUETA_DATO[dato])}</Text>
            </Pressable>
          </View>
          <Lista>
            {enJuego && mercado && (
              <Fila
                fuerte
                titulo={t("ficha_jornada", { round: enJuego.numero })}
                subtitulo={t("ficha_en_juego")}
                final={
                  <Pressable accessibilityRole="button" onPress={ciclar} hitSlop={6}>
                    {dato === "puntos" ? (
                      <Pildora texto="-" tono="neutro" solida />
                    ) : dato === "vs" ? (
                      <Pildora
                        texto={mercado.diferencia == null ? "-" : signo(Number(mercado.diferencia), 1, locale)}
                        tono={mercado.diferencia == null ? "neutro" : TONO[claseSigno(Number(mercado.diferencia))]}
                        solida
                      />
                    ) : (
                      <Pildora
                        texto={mercado.rentabilidad == null ? "-" : porcentaje(Number(mercado.rentabilidad), 1, locale)}
                        tono={mercado.diferencia == null ? "neutro" : TONO[claseSigno(Number(mercado.diferencia))]}
                        solida
                      />
                    )}
                  </Pressable>
                }
              />
            )}
            {[...resueltas].reverse().map((j) => {
              const { texto, tono } = datoDe(j);
              const sub =
                j.sp500 != null && j.puntos != null
                  ? t("ficha_jornada_sub", { points: j.puntos, sp: porcentaje(Number(j.sp500), 1, locale) })
                  : j.puntos != null
                    ? t("strategies_points", { count: j.puntos })
                    : undefined;
              return (
                <Fila
                  key={j.numero}
                  fuerte
                  titulo={t("ficha_jornada", { round: j.numero })}
                  subtitulo={sub}
                  final={
                    <Pressable accessibilityRole="button" onPress={ciclar} hitSlop={6}>
                      <Pildora texto={texto} tono={tono} solida />
                    </Pressable>
                  }
                />
              );
            })}
          </Lista>
        </View>
      )}

      <Lista>
        <Fila titulo={t("ficha_ver_clasificacion")} final={<Chevron />} alPulsar={() => router.navigate("/(pestanas)/liga")} />
      </Lista>

      <Pie>
        {t("ficha_resultados_pie")}
        {!ficha.casa ? `\n${t("strategies_user_strategy_disclaimer")}` : ""}
      </Pie>
    </View>
  );
}

const styles = StyleSheet.create({
  cuadricula: { flexDirection: "row", flexWrap: "wrap", overflow: "hidden" },
  celdaMetrica: { width: "50%", flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 6, minHeight: 44, paddingVertical: 11, paddingHorizontal: 14 },
  cabLista: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
});
