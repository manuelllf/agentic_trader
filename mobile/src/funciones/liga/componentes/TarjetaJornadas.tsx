import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import type { VistaJornada } from "../consultas/jornadas";

type Props = {
  jornadas: VistaJornada[];
  sp?: string | null;
  locale: "es" | "en";
};

/** Hasta diez jornadas: un punto por estrategia que gana al S&P, en verde; el resto, en gris. */
export function TarjetaJornadas({ jornadas, sp, locale }: Props) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const [abierta, setAbierta] = useState(true);
  const actual = jornadas.find((j) => j.enJuego) ?? jornadas[jornadas.length - 1];
  if (!actual) return null;

  return (
    <View style={[styles.tarjeta, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: abierta }} onPress={() => setAbierta(!abierta)} style={styles.cabecera}>
        <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>{t("app_jornadas_titulo")}</Text>
        <Svg width={12} height={12} viewBox="0 0 24 24">
          <Path d={abierta ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6"} fill="none" stroke={color.muted} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      {abierta && (
        <>
          <View style={styles.columnas}>
            {jornadas.map((j) => (
              <Columna key={j.id} jornada={j} actual={j.id === actual.id} />
            ))}
          </View>
          <View style={styles.resumen}>
            <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>
              {t("app_jornadas_resumen", { numero: actual.numero, estado: actual.enJuego ? t("app_jornadas_estado_juego") : t("app_jornadas_estado_cerrada") })}
            </Text>
            {sp ? (
              <Text style={[styles.chip, { color: color.ink, backgroundColor: color.raised, fontSize: medidas.infoSize }]}>
                {`${signo(Number(sp), 1, locale)} %`}
              </Text>
            ) : null}
          </View>
          {actual.total > 0 && (
            <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
              {t("app_jornadas_ganan", { ganan: actual.ganan, total: actual.total })}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

/**
 * Una jornada: los puntos crecen desde la base, encima va la marca del S&P (verde si subió, roja si bajó)
 * y debajo el número. Columnas de altura fija, así todo queda alineado.
 */
function Columna({ jornada, actual }: { jornada: VistaJornada; actual: boolean }) {
  const { color, medidas } = useTema();
  const marca = jornada.sp === null ? color.line2 : jornada.sp >= 0 ? color.good : color.bad;
  return (
    <View style={[styles.columna, actual && { backgroundColor: color.raised }]}>
      <View style={styles.puntos}>
        {jornada.signos.map((s, i) => (
          <Punto key={i} color={s === "+" ? color.accent : color.muted} />
        ))}
      </View>
      <View style={[styles.marca, { backgroundColor: marca }]} />
      <Text style={{ color: actual ? color.ink : color.muted, fontSize: medidas.infoSize, fontWeight: actual ? "700" : "500", fontVariant: ["tabular-nums"] }}>
        {jornada.numero}
      </Text>
    </View>
  );
}

function Punto({ color }: { color: string }) {
  return <View style={[styles.punto, { backgroundColor: color }]} />;
}

const PUNTO = 8;
const HUECO = 5;
const MAX_PUNTOS = 10;

const styles = StyleSheet.create({
  tarjeta: { paddingHorizontal: 12, paddingVertical: 14, gap: 12 },
  cabecera: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 36, paddingHorizontal: 4 },
  columnas: { flexDirection: "row", gap: 2 },
  columna: { flex: 1, minWidth: 0, alignItems: "center", paddingVertical: 8, gap: 8, borderRadius: 10 },
  puntos: { height: MAX_PUNTOS * PUNTO + (MAX_PUNTOS - 1) * HUECO, gap: HUECO, alignItems: "center", justifyContent: "flex-end" },
  marca: { width: 14, height: 4, borderRadius: 2 },
  punto: { width: PUNTO, height: PUNTO, borderRadius: PUNTO / 2 },
  resumen: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 4 },
  chip: { fontWeight: "700", fontVariant: ["tabular-nums"], paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: "hidden" },
});
