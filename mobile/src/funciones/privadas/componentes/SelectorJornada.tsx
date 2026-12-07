import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import Svg, { Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import { hapticaSeleccion } from "@/compartido/ui/haptica";

const IOS = Platform.OS === "ios";

type Props = {
  numero: number;
  total: number;
  enCurso: boolean;
  sp: number | null;
  puedeAnterior: boolean;
  puedeSiguiente: boolean;
  alAnterior: () => void;
  alSiguiente: () => void;
};

/** Barra de flechas para navegar por jornadas sin romper el gesto horizontal entre ligas (`.jn`). */
export function SelectorJornada({
  numero,
  total,
  enCurso,
  sp,
  puedeAnterior,
  puedeSiguiente,
  alAnterior,
  alSiguiente,
}: Props) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const estadoTexto = enCurso
    ? t("app_liga_privadas_estado_curso")
    : t("app_liga_privadas_estado_cerrada");
  const subtitulo = sp !== null
    ? t("app_liga_privadas_jornada_sub_sp", { estado: estadoTexto, sp: signo(sp, 1, locale) })
    : estadoTexto;

  return (
    <View style={styles.fila}>
      <BotonFlecha
        direccion="izq"
        etiqueta={t("app_liga_privadas_jornada_anterior")}
        deshabilitado={!puedeAnterior}
        onPress={() => {
          hapticaSeleccion();
          alAnterior();
        }}
      />
      <View style={styles.centro}>
        <Text numberOfLines={1} style={[styles.titulo, { color: color.ink }]}>
          {t("league_jornada_de", { round: numero, total })}
        </Text>
        <Text numberOfLines={1} style={[styles.subtitulo, { color: color.muted }]}>
          {subtitulo}
        </Text>
      </View>
      <BotonFlecha
        direccion="der"
        etiqueta={t("app_liga_privadas_jornada_siguiente")}
        deshabilitado={!puedeSiguiente}
        onPress={() => {
          hapticaSeleccion();
          alSiguiente();
        }}
      />
    </View>
  );
}

function BotonFlecha({
  direccion,
  etiqueta,
  deshabilitado,
  onPress,
}: {
  direccion: "izq" | "der";
  etiqueta: string;
  deshabilitado: boolean;
  onPress: () => void;
}) {
  const { color } = useTema();
  const d = direccion === "izq" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      accessibilityState={{ disabled: deshabilitado }}
      disabled={deshabilitado}
      onPress={onPress}
      android_ripple={!IOS && !deshabilitado ? { color: color.accentBg, borderless: true, radius: 22 } : undefined}
      style={({ pressed }) => [
        styles.boton,
        { backgroundColor: color.surface },
        deshabilitado && styles.deshabilitado,
        IOS && pressed && !deshabilitado && styles.pulsado,
      ]}
    >
      {IOS ? (
        <SymbolView
          name={direccion === "izq" ? "chevron.left" : "chevron.right"}
          size={17}
          weight="semibold"
          tintColor={color.ink}
        />
      ) : (
        <Svg width={20} height={20} viewBox="0 0 24 24">
          <Path d={d} fill="none" stroke={color.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fila: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 14,
    minHeight: 52,
  },
  centro: { flex: 1, alignItems: "center", minWidth: 0 },
  titulo: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  subtitulo: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  boton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  deshabilitado: { opacity: 0.3 },
  pulsado: { opacity: 0.7 },
});
