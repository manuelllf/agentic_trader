import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Chevron } from "@/compartido/ui/Fila";
import { Escudo } from "@/compartido/ui/Escudo";
import { CASA } from "@/compartido/ui/casas";
import { useMercadoAprender } from "../consultas/aprender";
import { pasanConRoe, type MercadoAprender } from "../modelo/aprender";
import { FilaPlana, PaginaTexto, Parrafo, Rico, Subtitulo, Titular } from "./Texto";

/** Cómo funciona (R39): lectura editorial con los 5 pasos, reparto IA/código, ejemplo y garantías. */
export function PantallaComoFunciona() {
  const t = useTranslations();
  const router = useRouter();
  const idioma = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const mercado = useMercadoAprender();
  const cifras = mercado.data ? cifrasDe(mercado.data, idioma) : null;

  const pasos = [
    { titulo: t("help_step_1_title"), texto: cifras ? t("help_step_1_text", { total: cifras.total }) : t("help_step_1_text_sin_cifra"), cifra: cifras ? t("help_step_1_stat", { total: cifras.total }) : null, extra: null as string | null },
    { titulo: t("help_step_2_title"), texto: t("help_step_2_text"), cifra: cifras?.pasan ? t("help_step_2_stat", { umbral: cifras.umbral, pasan: cifras.pasan }) : null, extra: null },
    { titulo: t("help_step_3_title"), texto: t("help_step_3_text"), cifra: null, extra: t("help_step_3_extra") },
    { titulo: t("help_step_4_title"), texto: t("help_step_4_text"), cifra: null, extra: null },
    { titulo: t("help_step_5_title"), texto: t("help_step_5_text"), cifra: null, extra: null },
  ];
  const listas = [
    { cab: t("help_model_title"), items: [1, 2, 3, 4].map((i) => t(`help_model_item_${i}`)) },
    { cab: t("help_code_title"), items: [1, 2, 3, 4].map((i) => t(`help_code_item_${i}`)) },
  ];
  const notas = [
    { clave: "help_score_fundamentals", nota: 70 },
    { clave: "help_score_valuation", nota: 50 },
    { clave: "help_score_financing", nota: 80 },
    { clave: "help_score_catalyst", nota: 60 },
  ].map(({ clave, nota }) => {
    const [nombre, peso] = t(clave).split(" · ");
    return { clave, nombre: nombre ?? "", peso: peso ?? "", nota };
  });
  const fairness = ["rules", "results", "scores", "house", "admin"];

  return (
    <PaginaTexto titulo={t("app_cuenta_como_funciona")}>
      <Titular>{t("help_heading")}</Titular>

      {mercado.isPending ? <ActivityIndicator color={color.muted} /> : null}
      <View style={styles.pasos}>
        {pasos.map((p) => (
          <View key={p.titulo} style={styles.paso}>
            <Subtitulo>{p.titulo}</Subtitulo>
            <Parrafo>{p.texto}</Parrafo>
            {p.cifra ? <Text style={[styles.mini, { color: color.muted }]}>{p.cifra}</Text> : null}
            {p.extra ? <Text style={[styles.mini, { color: color.muted }]}>{p.extra}</Text> : null}
          </View>
        ))}
      </View>

      <Subtitulo>{t("help_ai_or_code_heading")}</Subtitulo>
      {listas.map((l) => (
        <View key={l.cab} style={styles.paso}>
          <Text style={[styles.etiqueta, { color: color.muted }]}>{l.cab}</Text>
          {l.items.map((texto, i) => (
            <FilaPlana key={texto} primera={i === 0} minHeight={48} titulo={texto} />
          ))}
        </View>
      ))}

      <Subtitulo>{t("help_example_title")}</Subtitulo>
      <Parrafo>{t("help_example_intro")}</Parrafo>
      <View>
        <FilaPlana
          primera
          fuerte
          titulo={t("help_example_company")}
          subtitulo={`${t("help_example_ticker")}, ${t("help_example_sector")}`}
          inicio={<Escudo nombre={t("help_example_company")} valor={{ forma: "escudo", dibujo: "mitades", color1: CASA.alpha.color, color2: "#F2C94C", iniciales: "EJ" }} tamano={34} />}
        />
        {notas.map((n) => (
          <FilaPlana
            key={n.clave}
            minHeight={50}
            titulo={n.nombre}
            subtitulo={n.peso}
            final={<Text style={[styles.nota, { color: color.ink }]}>{n.nota}</Text>}
          />
        ))}
        <FilaPlana
          fuerte
          minHeight={50}
          titulo={t("help_example_total")}
          final={<Text style={[styles.nota, { color: color.ink }]}>{`64 ${t("help_out_of_100")}`}</Text>}
        />
      </View>
      <Text style={[styles.mini, { color: color.muted }]}>{`${t("app_cuenta_ejemplo")}. ${t("help_example_reason")}`}</Text>

      <Subtitulo>{t("help_fairness_title")}</Subtitulo>
      <View style={styles.pasos}>
        {fairness.map((k) => (
          <Rico key={k} texto={t(`help_fairness_${k}`)} />
        ))}
      </View>
      <Text style={[styles.mini, { color: color.ink2 }]}>
        <Text style={{ fontWeight: "700", color: color.ink }}>{t("help_question_heading")} </Text>
        {t("help_question_text")}
      </Text>

      <Text style={[styles.mini, { color: color.muted }]}>
        {t("help_disclaimer")}{" "}
        <Text onPress={() => router.push("/paginas/legal/terminos")} accessibilityRole="link" style={{ color: color.accent, fontWeight: "600" }}>
          {t("legal_terms_short")}
        </Text>
      </Text>

      <View style={styles.cta}>
        <Boton texto={t("app_cuenta_crear_estrategia")} onPress={() => router.navigate("/(pestanas)/crear")} />
      </View>

      <View>
        <FilaPlana primera titulo={t("help_view_standings")} final={<Chevron />} alPulsar={() => router.navigate("/(pestanas)/liga")} />
        <FilaPlana titulo={t("help_aprender")} final={<Chevron />} alPulsar={() => router.push("/paginas/aprender")} />
      </View>
    </PaginaTexto>
  );
}

/** Las cifras del método ya formateadas. Sin datos, null: la página no inventa ninguna. */
function cifrasDe(m: MercadoAprender, idioma: "es" | "en") {
  const pasan = pasanConRoe(m, m.roe.defecto);
  const formato = new Intl.NumberFormat(idioma === "en" ? "en-GB" : "es-ES");
  return {
    total: formato.format(m.total),
    umbral: m.roe.defecto,
    pasan: pasan === null ? null : formato.format(pasan),
  };
}

const styles = StyleSheet.create({
  pasos: { gap: 10 },
  paso: { gap: 4 },
  etiqueta: { fontSize: 13, fontWeight: "600", marginTop: 4 },
  nota: { fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  mini: { fontSize: 13, lineHeight: 18 },
  cta: { marginTop: 6 },
});
