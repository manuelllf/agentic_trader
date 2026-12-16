import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { Chevron } from "@/compartido/ui/Fila";
import { Pie } from "@/compartido/ui/Pie";
import { Pildora, type Tono } from "@/compartido/ui/Pildora";
import { OBSERVACIONES_MINIMAS } from "../modelo/grafica";
import type { FichaApi, JornadaFicha, MercadoFicha, Quitada, RendimientoFicha } from "../modelo/tipos";
import { AportesFicha } from "./AportesFicha";
import { GraficaRendimiento } from "./GraficaRendimiento";
import { BloquePrivado } from "./MetodologiaFicha";

type Dato = "vs" | "rent" | "puntos";
const DATOS: Dato[] = ["rent", "vs", "puntos"];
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

/** Pestaña Resultados de la ficha (maqueta R19-R20): gráfica diaria, 8 métricas y jornadas. */
export function ResultadosFicha({ ficha, locale }: { ficha: FichaApi; locale: "es" | "en" }) {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const [dato, setDato] = useState<Dato>("rent");
  const ciclar = () => setDato((d) => DATOS[(DATOS.indexOf(d) + 1) % DATOS.length] ?? "rent");

  const rendimiento = (ficha.rendimiento ?? null) as RendimientoFicha | null;
  const mercado = (ficha.mercado ?? null) as MercadoFicha | null;
  const serie = rendimiento?.serie ?? [];
  const conSerie = rendimiento != null && rendimiento.estado !== "privado" && rendimiento.estado !== "sin_datos" && serie.length > 0;

  const jornadas = [...ficha.jornadas].sort((a, b) => a.numero - b.numero);
  const resueltas = jornadas.filter((j) => j.rentabilidad !== null && j.rentabilidad !== undefined);
  const ultima = jornadas[jornadas.length - 1];
  const enCurso = ultima && (ultima.rentabilidad === null || ultima.rentabilidad === undefined) && mercado ? ultima : null;
  const puntosTotales = resueltas.reduce((suma, j) => suma + (j.puntos ?? 0), 0);

  if (!conSerie && resueltas.length === 0 && !enCurso) {
    if (rendimiento?.estado === "privado") {
      return <BloquePrivado titulo={t("app_ficha_sin_resultados_t")} texto={t("strategies_daily_performance_private")} />;
    }
    return <BloquePrivado titulo={t("app_ficha_sin_resultados_t")} texto={t("app_ficha_sin_resultados_d")} />;
  }

  const datoDe = (j: JornadaFicha): { texto: string; tono: Tono } => {
    const rent = j.rentabilidad == null ? null : Number(j.rentabilidad);
    const sp = j.sp500 == null ? null : Number(j.sp500);
    const vs = rent !== null && sp !== null ? rent - sp : null;
    if (dato === "puntos") return { texto: j.puntos != null ? String(j.puntos) : "-", tono: "neutro" };
    if (dato === "vs") return { texto: vs === null ? "-" : signo(vs, 1, locale), tono: vs === null ? "neutro" : TONO[claseSigno(vs)] };
    return { texto: rent === null ? "-" : porcentaje(rent, 1, locale), tono: rent === null ? "neutro" : TONO[claseSigno(rent)] };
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
      [t("app_ficha_caida_maxima"), fraccion(metricas?.max_drawdown, locale)],
      ["Sharpe", ratio(metricas?.sharpe, locale)],
      ["Sortino", ratio(metricas?.sortino, locale)],
      [t("ficha_posiciones"), hayCartera || ficha.casa !== "omega" ? String(pesos.length) : "-"],
      [t("ficha_mayor_peso"), hayCartera ? `${formatoNumero(Math.max(...pesos), 1, locale)}\u00A0%` : "-"],
    ];

    bloqueSerie = (
      <View style={styles.bloqueSerie}>
        <GraficaRendimiento serie={serie} locale={locale} />

        <View style={styles.cuadricula}>
          {datos.map(([etiqueta, valor], idx) => (
            <View
              key={etiqueta}
              style={[
                styles.celdaMetrica,
                idx % 2 === 0 ? styles.celdaIzq : styles.celdaDer,
                idx >= 2 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              ]}
            >
              <Text numberOfLines={1} style={[styles.etiqMetrica, { color: color.muted }]}>{etiqueta}</Text>
              <Text numberOfLines={1} style={[styles.valMetrica, { color: color.ink }]}>{valor}</Text>
            </View>
          ))}
        </View>

        <Pie>
          {[
            pocas ? t("app_ficha_pocas_sesiones", { min: OBSERVACIONES_MINIMAS }) : null,
            hayCartera && efectivo > 0.1 ? t("app_ficha_con_dividendos", { cash: formatoNumero(efectivo, 1, locale) }) : null,
            rendimiento.provisional_hasta ? t("app_ficha_provisional") : null,
            rendimiento.incompleta ? t("strategies_incomplete_series_note") : null,
          ]
            .filter(Boolean)
            .join(" ") || rendimiento.metodologia}
        </Pie>
      </View>
    );
  }

  const quitadas = rendimiento?.quitadas ?? [];
  const nombres = (ficha.receta?.nombres ?? {}) as Record<string, string>;
  // Las de la casa no traen nombres en la receta: se usan los de la cartera.
  const nombresAportes: Record<string, string> = {
    ...Object.fromEntries(ficha.posiciones.flatMap((p) => (p.nombre ? [[p.ticker, p.nombre]] : []))),
    ...nombres,
  };
  const textoQuitada = (q: Quitada) => {
    if (q.jornada == null) return t("app_ficha_quitada_proxima");
    if (q.puntos != null) {
      const points = formatoNumero(Math.abs(q.puntos), 1, locale);
      return t(q.puntos >= 0 ? "app_ficha_quitada_mejor" : "app_ficha_quitada_peor", { round: q.jornada, points });
    }
    if (q.rentabilidad != null && q.estrategia != null) {
      return t("app_ficha_quitada_desde", {
        round: q.jornada,
        ret: porcentaje(q.rentabilidad, 1, locale),
        mine: porcentaje(q.estrategia, 1, locale),
      });
    }
    return t("app_ficha_quitada_solo", { round: q.jornada });
  };

  return (
    <View style={styles.raiz}>
      {bloqueSerie}

      <AportesFicha aportes={rendimiento?.aportes} nombres={nombresAportes} locale={locale} />

      {quitadas.length > 0 && (
        <View style={styles.bloqueJornadas}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("app_ficha_quitadas_h")}</Text>
          <View style={styles.listaJornadas}>
            {quitadas.map((q, idx) => (
              <View
                key={q.ticker}
                style={[styles.fila, idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}
              >
                <View style={styles.ladoIzq}>
                  <Text style={[styles.tituloFila, { color: color.ink }]}>{nombres[q.ticker] ?? q.ticker}</Text>
                  <Text style={[styles.subFila, { color: color.muted }]}>{textoQuitada(q)}</Text>
                </View>
                {q.rentabilidad != null && <Pildora texto={porcentaje(q.rentabilidad, 1, locale)} tono="neutro" solida />}
              </View>
            ))}
          </View>
        </View>
      )}

      {(resueltas.length > 0 || enCurso) && (
        <View style={styles.bloqueJornadas}>
          <View style={styles.secCab}>
            <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("app_ficha_jornadas_h")}</Text>
            <Pressable accessibilityRole="button" onPress={ciclar} hitSlop={8} style={styles.botonCiclo}>
              <Text style={[styles.enlace, { color: color.accent }]}>{t(ETIQUETA_DATO[dato])}</Text>
            </Pressable>
          </View>
          <Text style={[styles.mini, { color: color.muted }]}>
            {t("app_ficha_jornadas_resumen", { count: resueltas.length, points: puntosTotales })}
          </Text>

          <View style={styles.listaJornadas}>
            {enCurso && mercado && (
              <View style={styles.fila}>
                <View style={styles.ladoIzq}>
                  <Text style={[styles.tituloFila, { color: color.ink }]}>{t("ficha_jornada", { round: enCurso.numero })}</Text>
                  <Text style={[styles.subFila, { color: color.muted }]}>{t("app_ficha_jornada_en_curso")}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={t(ETIQUETA_DATO[dato])} onPress={ciclar} hitSlop={6}>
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
              </View>
            )}

            {[...resueltas].reverse().map((j, idx) => {
              const { texto, tono } = datoDe(j);
              const sub =
                j.sp500 != null && j.puntos != null
                  ? t("app_ficha_jornada_detalle", { points: j.puntos, sp: porcentaje(Number(j.sp500), 1, locale) })
                  : j.puntos != null
                    ? t("strategies_points", { count: j.puntos })
                    : undefined;
              return (
                <View
                  key={j.numero}
                  style={[
                    styles.fila,
                    (idx > 0 || Boolean(enCurso)) && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
                  ]}
                >
                  <View style={styles.ladoIzq}>
                    <Text style={[styles.tituloFila, { color: color.ink }]}>{t("ficha_jornada", { round: j.numero })}</Text>
                    {sub ? <Text style={[styles.subFila, { color: color.muted }]}>{sub}</Text> : null}
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel={t(ETIQUETA_DATO[dato])} onPress={ciclar} hitSlop={6}>
                    <Pildora texto={texto} tono={tono} solida />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        onPress={() => router.navigate("/(pestanas)/liga")}
        style={({ pressed }) => [
          styles.fila,
          { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
          pressed && { opacity: 0.7 },
        ]}
      >
        <Text style={[styles.verClasif, { color: color.accent }]}>{t("ficha_ver_clasificacion")}</Text>
        <Chevron />
      </Pressable>

      <Pie>
        {t("ficha_resultados_pie")}
        {!ficha.casa ? `\n${t("strategies_user_strategy_disclaimer")}` : ""}
      </Pie>
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { gap: 18 },
  bloqueSerie: { gap: 14 },
  cuadricula: { flexDirection: "row", flexWrap: "wrap", marginTop: 4 },
  celdaMetrica: { width: "50%", flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 6, paddingVertical: 11 },
  celdaIzq: { paddingRight: 13 },
  celdaDer: { paddingLeft: 13 },
  etiqMetrica: { fontSize: 15, lineHeight: 20, flexShrink: 1 },
  valMetrica: { fontSize: 15, lineHeight: 20, fontWeight: "700", fontVariant: ["tabular-nums"] },
  bloqueJornadas: { gap: 4 },
  secCab: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  botonCiclo: { minHeight: 36, justifyContent: "center", paddingLeft: 8 },
  enlace: { fontSize: 15, fontWeight: "600" },
  mini: { fontSize: 13, lineHeight: 18 },
  listaJornadas: { marginTop: 4 },
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 8 },
  ladoIzq: { flex: 1, minWidth: 0, gap: 1 },
  tituloFila: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  subFila: { fontSize: 15, lineHeight: 20 },
  verClasif: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: "600" },
});
