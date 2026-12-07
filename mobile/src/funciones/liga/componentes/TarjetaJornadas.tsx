import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import type { VistaJornada } from "../consultas/jornadas";

type Props = {
  jornadas: VistaJornada[];
  sp?: string | null;
  locale: "es" | "en";
};

/** Hasta diez jornadas: un punto por estrategia que gana al S&P, en verde; el resto, en gris. */
export function TarjetaJornadas({ jornadas, sp, locale }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const [abierta, setAbierta] = useState(true);
  const [elegida, setElegida] = useState<number | null>(null);
  const actual = jornadas.find((j) => j.enJuego) ?? jornadas[jornadas.length - 1];
  if (!actual) return null;
  // Al tocar una jornada, el resumen pasa a contar esa; por defecto, la que está en juego.
  const seleccionada = jornadas.find((j) => j.id === elegida) ?? actual;

  return (
    <View style={[styles.tarjeta, { backgroundColor: color.surface }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: abierta }} onPress={() => setAbierta(!abierta)} style={styles.cabecera}>
        <Text style={styles.titulo(color.ink)}>{t("app_jornadas_titulo")}</Text>
        {/* Chevrón a la derecha que gira hacia abajo al abrir, como en la maqueta. */}
        <Svg width={8} height={14} viewBox="0 0 8 14" style={{ transform: [{ rotate: abierta ? "90deg" : "0deg" }] }}>
          <Path d="M1.5 1.5 6.5 7l-5 5.5" fill="none" stroke={color.muted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      {abierta && (
        <>
          <View style={styles.columnas}>
            {jornadas.map((j) => (
              <Columna
                key={j.id}
                jornada={j}
                seleccionada={j.id === seleccionada.id}
                alPulsar={j.enJuego || j.total > 0 ? () => { hapticaSeleccion(); setElegida(j.id); } : undefined}
              />
            ))}
          </View>
          <Text style={styles.resumen(color.ink)}>
            {t("app_jornadas_resumen", { numero: seleccionada.numero, estado: seleccionada.enJuego ? t("app_jornadas_estado_juego") : t("app_jornadas_estado_cerrada") })}
            {seleccionada.sp !== null ? <Text style={{ fontVariant: ["tabular-nums"] }}>{` ${signo(Number(seleccionada.sp), 1, locale)} %`}</Text> : null}
          </Text>
          {seleccionada.total > 0 && (
            <Text style={styles.ganan(color.muted)}>
              {t(seleccionada.enJuego ? "app_jornadas_ganan" : "app_jornadas_ganaron", { ganan: seleccionada.ganan, total: seleccionada.total })}
            </Text>
          )}
          <View style={styles.leyenda}>
            <View style={styles.leyendaItem}>
              <View style={[styles.leyendaPunto, { backgroundColor: color.accent }]} />
              <Text style={{ color: color.muted, fontSize: 12 }}>{t("app_jornadas_leyenda_gana")}</Text>
            </View>
            <View style={styles.leyendaItem}>
              <View style={[styles.leyendaRaya, { backgroundColor: color.muted }]} />
              <Text style={{ color: color.muted, fontSize: 12 }}>{t("app_jornadas_leyenda_sp")}</Text>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

/**
 * Una jornada: los puntos crecen desde la base, encima va la marca del S&P (verde si subió, roja si bajó)
 * y debajo el número. Columnas de altura fija, así todo queda alineado.
 */
function Columna({ jornada, seleccionada, alPulsar }: { jornada: VistaJornada; seleccionada: boolean; alPulsar?: () => void }) {
  const { color, esquema } = useTema();
  const marca = jornada.sp === null ? color.line2 : jornada.sp >= 0 ? color.good : color.bad;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: seleccionada, disabled: !alPulsar }}
      disabled={!alPulsar}
      onPress={alPulsar}
      style={[styles.columna, seleccionada && { backgroundColor: color.raised }]}
    >
      <View style={styles.puntos}>
        {jornada.signos.map((s, i) => (
          <Punto key={i} color={s === "+" ? color.accent : esquema === "oscuro" ? "#5B6169" : "#B9C1C0"} />
        ))}
      </View>
      <View style={[styles.marca, { backgroundColor: marca, width: jornada.sp === null ? 10 : Math.min(20, Math.round(6 + Math.abs(jornada.sp) * 4)) }]} />
      <Text style={{ color: seleccionada ? color.ink : color.muted, fontSize: 12, fontWeight: seleccionada ? "700" : "500", fontVariant: ["tabular-nums"] }}>
        {jornada.numero}
      </Text>
    </Pressable>
  );
}

function Punto({ color }: { color: string }) {
  return <View style={[styles.punto, { backgroundColor: color }]} />;
}

const PUNTO = 8;
const HUECO = 5;

const styles = {
  ...StyleSheet.create({
    tarjeta: { paddingHorizontal: 10, paddingTop: 14, paddingBottom: 12, borderRadius: 22 },
    cabecera: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4, paddingBottom: 8, minHeight: 30 },
    columnas: { flexDirection: "row", gap: 2 },
    columna: { flex: 1, minWidth: 0, alignItems: "center", justifyContent: "flex-end", paddingTop: 6, paddingBottom: 4, gap: 4, borderRadius: 10 },
    // La columna crece con el número de estrategias, como en la maqueta: sin altura fija.
    puntos: { gap: HUECO, alignItems: "center" },
    marca: { width: 14, height: 4, borderRadius: 2 },
    punto: { width: PUNTO, height: PUNTO, borderRadius: PUNTO / 2 },
    leyenda: { flexDirection: "row", gap: 16, marginTop: 10, paddingHorizontal: 6 },
    leyendaItem: { flexDirection: "row", alignItems: "center", gap: 6 },
    leyendaPunto: { width: 8, height: 8, borderRadius: 4 },
    leyendaRaya: { width: 14, height: 4, borderRadius: 2 },
  }),
  // Tipografía de `.lv-jor`: título 15/600, resumen 16/600 y la línea de debajo 14/20.
  titulo: (tinta: string) => ({ color: tinta, fontSize: 15, fontWeight: "600" as const }),
  resumen: (tinta: string) => ({ color: tinta, fontSize: 16, lineHeight: 22, fontWeight: "600" as const, paddingHorizontal: 6, paddingTop: 14 }),
  ganan: (tinta: string) => ({ color: tinta, fontSize: 14, lineHeight: 20, paddingHorizontal: 6, marginTop: 3 }),
};
