import { StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { signo } from "@vennett/liga-dominio";
import { useTema } from "@/compartido/tema/useTema";
import type { Panel, ResumenPuesto } from "../modelo/ranking";

function formatoPuntos(valor: number, locale: "es" | "en"): string {
  return signo(Math.abs(valor), 1, locale).replace(/^\+/, "");
}

type Props = {
  resumen: ResumenPuesto;
  panel: Panel;
  jornadaNumero: number | null;
  esActual: boolean;
};

/** Puesto grande y frase de ventaja o distancia frente al líder (`.pv-hero`). */
export function HeroPuesto({ resumen, panel, jornadaNumero, esActual }: Props) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();

  if (!resumen.participa) {
    if (panel === "tabla") return null;
    const titulo = !esActual && jornadaNumero !== null
      ? t("app_liga_privadas_no_participaste_j", { numero: jornadaNumero })
      : t("app_liga_privadas_sin_res_semana");
    const nota = !esActual
      ? t("app_liga_privadas_no_estaba_apuntada")
      : resumen.tieneEstrategia
        ? t("app_liga_privadas_esperando_cierre")
        : t("app_liga_privadas_no_estaba_apuntada");
    return (
      <View style={styles.hero}>
        <View style={styles.meta}>
          <Text style={[styles.metaTitulo, { color: color.ink }]}>{titulo}</Text>
          <Text style={[styles.metaSub, { color: color.ink2 }]}>{nota}</Text>
        </View>
      </View>
    );
  }

  const deCuantos = panel === "tabla"
    ? t("app_liga_privadas_de_temporada", { total: resumen.total })
    : esActual || jornadaNumero === null
      ? t("app_liga_privadas_de_semana", { total: resumen.total })
      : t("app_liga_privadas_de_jornada", { total: resumen.total, numero: jornadaNumero });

  const fraseMargen = resumen.margen !== null && resumen.rival
    ? Math.round(resumen.margen * 10) === 0
      ? t("app_liga_privadas_empate_con", { alias: resumen.rival })
      : resumen.esLider
      ? t("app_liga_privadas_delante_de", {
          puntos: formatoPuntos(resumen.margen, locale),
          alias: resumen.rival,
        })
      : t("app_liga_privadas_a_puntos_de", {
          puntos: formatoPuntos(resumen.margen, locale),
          alias: resumen.rival,
        })
    : null;

  return (
    <View style={styles.hero}>
      <Text style={[styles.puesto, { color: resumen.esLider ? color.brass : color.ink }]}>
        {t("app_liga_privadas_ordinal", { puesto: resumen.puesto })}
      </Text>
      <View style={styles.meta}>
        <Text style={[styles.metaTitulo, { color: color.ink }]}>{deCuantos}</Text>
        {fraseMargen ? (
          <Text style={[styles.metaSub, { color: color.ink2 }]}>{fraseMargen}</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { flexDirection: "row", alignItems: "flex-end", gap: 14, marginTop: 16, marginBottom: 4 },
  puesto: {
    fontSize: 60,
    lineHeight: 60,
    fontWeight: "700",
    letterSpacing: -2.4,
    fontVariant: ["tabular-nums"],
  },
  meta: { flex: 1, minWidth: 0, paddingBottom: 4 },
  metaTitulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  metaSub: { fontSize: 15, lineHeight: 20, marginTop: 2 },
});
