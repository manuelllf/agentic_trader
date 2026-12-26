import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { fecha, signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";
import type { VistaJornada } from "../consultas/jornadas";

type Props = {
  jornadas: VistaJornada[];
  locale: "es" | "en";
};

const ANDROID = Platform.OS === "android";

/** Tarjeta de jornadas calcada a `.gr` / `.cols` de la maqueta: puntos por estrategia y marca del S&P. */
export function TarjetaJornadas({ jornadas, locale }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const [abierta, setAbierta] = useState(true);
  const [elegida, setElegida] = useState<number | null>(null);
  const actual = jornadas.find((j) => j.enJuego) ?? jornadas[jornadas.length - 1];
  if (!actual) return null;

  const seleccionada = jornadas.find((j) => j.id === elegida) ?? actual;
  const estado = seleccionada.pendiente
    ? t("app_liga_jornadas_estado_pendiente", { fecha: fecha(seleccionada.diaInicio ?? "", new Date(), locale) })
    : seleccionada.enJuego
      ? t("app_liga_jornadas_estado_curso")
      : t("app_liga_jornadas_estado_cerrada");
  const resumen = !seleccionada.pendiente && seleccionada.sp !== null
    ? t("app_liga_jornadas_resumen_sp", {
        numero: seleccionada.numero,
        estado,
        sp: signo(seleccionada.sp, 1, locale),
      })
    : t("app_liga_jornadas_resumen", { numero: seleccionada.numero, estado });

  return (
    <View style={[styles.tarjeta, { backgroundColor: color.surface }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: abierta }}
        onPress={() => setAbierta(!abierta)}
        android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
        style={({ pressed }) => [styles.cabecera, !ANDROID && pressed && styles.pulsado]}
      >
        <Text style={[styles.titulo, { color: color.ink }]}>{t("app_liga_jornadas_titulo")}</Text>
        <Svg width={20} height={20} viewBox="0 0 24 24" accessible={false}>
          <Path
            d={abierta ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}
            fill="none"
            stroke={color.ink}
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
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
                etiqueta={t("app_liga_jornadas_aria", { numero: j.numero })}
                alPulsar={j.enJuego || j.total > 0 ? () => { hapticaSeleccion(); setElegida(j.id); } : undefined}
              />
            ))}
          </View>
          <Text style={[styles.resumen, { color: color.ink }]}>{resumen}</Text>
          {!seleccionada.pendiente && seleccionada.total > 0 && (
            <Text style={[styles.ganan, { color: color.muted }]}>
              {t(seleccionada.enJuego ? "app_liga_jornadas_ganan" : "app_liga_jornadas_ganaron", {
                ganan: seleccionada.ganan,
                total: seleccionada.total,
              })}
            </Text>
          )}
          <View style={styles.leyenda}>
            <View style={styles.leyendaItem}>
              <View style={[styles.leyendaPunto, { backgroundColor: color.accent }]} />
              <Text style={[styles.leyendaTexto, { color: color.muted }]}>{t("app_liga_jornadas_leyenda_gana")}</Text>
            </View>
            <View style={styles.leyendaItem}>
              <View style={[styles.leyendaRaya, { backgroundColor: color.muted }]} />
              <Text style={[styles.leyendaTexto, { color: color.muted }]}>{t("app_liga_jornadas_leyenda_sp")}</Text>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

/** Columna de una jornada: los puntos ganadores van abajo y los demás arriba, como en `.cols .ps`. */
function Columna({
  jornada,
  seleccionada,
  etiqueta,
  alPulsar,
}: {
  jornada: VistaJornada;
  seleccionada: boolean;
  etiqueta: string;
  alPulsar?: () => void;
}) {
  const { color, esquema } = useTema();
  const marca = jornada.pendiente ? color.line2
    : jornada.sp !== null && jornada.sp > 0 ? color.good
    : jornada.sp !== null && jornada.sp < 0 ? color.bad : color.line2;
  const gris = esquema === "oscuro" ? "#59646A" : "#AEB8B7";
  // Los que ganan al S&P se apilan en la base, justo encima de la marca.
  const signosOrdenados = [...jornada.signos].sort((a, b) => (a === "+" ? 1 : 0) - (b === "+" ? 1 : 0));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      accessibilityState={{ selected: seleccionada, disabled: !alPulsar }}
      disabled={!alPulsar}
      onPress={alPulsar}
      style={[styles.columna, seleccionada && { backgroundColor: color.surface2 }]}
    >
      <View style={styles.puntos}>
        {signosOrdenados.map((s, i) => (
          <View key={i} style={[styles.punto, { backgroundColor: s === "+" ? color.accent : gris }]} />
        ))}
      </View>
      <View style={[styles.marca, { backgroundColor: marca }]} />
      <Text
        style={[
          styles.numero,
          { color: seleccionada ? color.ink : color.muted, fontWeight: seleccionada ? "700" : "500" },
        ]}
      >
        {jornada.numero}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tarjeta: { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 14, borderRadius: 14 },
  cabecera: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  titulo: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  columnas: { flexDirection: "row", gap: 2, marginTop: 8 },
  columna: { flex: 1, minWidth: 0, minHeight: 84, alignItems: "center", justifyContent: "flex-end", paddingTop: 6, paddingBottom: 5, gap: 5, borderRadius: 10 },
  puntos: { gap: 2, alignItems: "center" },
  punto: { width: 5, height: 5, borderRadius: 2.5 },
  marca: { width: 16, height: 3, borderRadius: 2 },
  numero: { fontSize: 13, lineHeight: 16, fontVariant: ["tabular-nums"] },
  resumen: { fontSize: 17, lineHeight: 22, fontWeight: "700", marginTop: 12, fontVariant: ["tabular-nums"] },
  ganan: { fontSize: 15, lineHeight: 20, marginTop: 2 },
  leyenda: { flexDirection: "row", gap: 16, marginTop: 8 },
  leyendaItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  leyendaPunto: { width: 7, height: 7, borderRadius: 3.5 },
  leyendaRaya: { width: 14, height: 3, borderRadius: 2 },
  leyendaTexto: { fontSize: 13, lineHeight: 18 },
  pulsado: { opacity: 0.7 },
});
