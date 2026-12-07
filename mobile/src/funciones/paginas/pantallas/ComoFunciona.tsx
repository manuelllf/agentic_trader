import { ActivityIndicator, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Escudo } from "@/compartido/ui/Escudo";
import { CASA } from "@/compartido/ui/casas";
import { useMercadoAprender } from "../consultas/aprender";
import { pasanConRoe, type MercadoAprender } from "../modelo/aprender";
import { PaginaTexto, Parrafo, Rico, Subtitulo, Titular } from "./Texto";

/** Cómo funciona (página 49): cómo entran las empresas, qué pone la IA y qué hace el código, un ejemplo y las garantías. */
export function PantallaComoFunciona() {
  const t = useTranslations();
  const router = useRouter();
  const idioma = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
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
  // Notas de ejemplo sobre 100: 70·30 % + 50·30 % + 80·20 % + 60·20 % = 64.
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
    <PaginaTexto titulo={t("help_title")}>
      <Titular>{t("help_heading")}</Titular>
      <Parrafo>{t("help_intro")}</Parrafo>

      {mercado.isPending ? <ActivityIndicator color={color.muted} /> : null}
      <Lista>
        {pasos.map((p, i) => (
          <View key={p.titulo} style={{ paddingVertical: 14, gap: 6 }}>
            <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
              <Text style={{ color: color.accent, fontWeight: "700", fontSize: 15 }}>{i + 1}</Text>
              <Text style={{ color: color.ink, fontWeight: "700", fontSize: 16, flex: 1 }}>{p.titulo}</Text>
            </View>
            <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{p.texto}</Text>
            {p.cifra ? <Text style={{ color: color.muted, fontSize: 13 }}>{p.cifra}</Text> : null}
            {p.extra ? <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{p.extra}</Text> : null}
          </View>
        ))}
      </Lista>

      <Subtitulo>{t("help_ai_or_code_heading")}</Subtitulo>
      {listas.map((l) => (
        <View key={l.cab} style={{ gap: 8 }}>
          <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 4 }}>{l.cab}</Text>
          <Lista>
            {l.items.map((texto) => (
              <Text key={texto} style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22, paddingVertical: 12 }}>{texto}</Text>
            ))}
          </Lista>
        </View>
      ))}

      <Subtitulo>{t("help_example_title")}</Subtitulo>
      <Parrafo>{t("help_example_intro")}</Parrafo>
      <Lista>
        <Fila
          titulo={t("help_example_company")}
          subtitulo={`${t("help_example_ticker")} · ${t("help_example_sector")}`}
          inicio={<Escudo nombre={t("help_example_company")} valor={{ forma: "escudo", dibujo: "mitades", color1: CASA.alpha.color, color2: "#F2C94C", iniciales: "EJ" }} tamano={34} />}
        />
        {notas.map((n) => (
          <Fila key={n.clave} titulo={n.nombre} subtitulo={n.peso} final={<Text style={{ color: color.ink, fontWeight: "700", fontSize: 17 }}>{n.nota}</Text>} />
        ))}
        <Fila titulo={t("help_example_total")} final={<Text style={{ color: color.ink, fontWeight: "700", fontSize: 17 }}>{`64 ${t("help_out_of_100")}`}</Text>} />
      </Lista>
      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{`${t("help_example_disclaimer")}. ${t("help_example_reason")}`}</Text>

      <Subtitulo>{t("help_fairness_title")}</Subtitulo>
      <Lista>
        {fairness.map((k) => (
          <View key={k} style={{ paddingVertical: 12 }}>
            <Rico texto={t(`help_fairness_${k}`)} />
          </View>
        ))}
      </Lista>
      <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>
        <Text style={{ fontWeight: "700", color: color.ink }}>{t("help_question_heading")} </Text>
        {t("help_question_text")}
      </Text>

      <Boton texto={t("help_create_strategy")} onPress={() => router.navigate("/(pestanas)/crear")} />
      <Lista>
        <Fila titulo={t("help_view_standings")} alPulsar={() => router.navigate("/(pestanas)/liga")} />
        <Fila titulo={t("help_aprender")} alPulsar={() => router.push("/paginas/aprender")} />
      </Lista>
      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>
        {t("help_disclaimer")}{" "}
        <Text onPress={() => router.push("/paginas/legal/terminos")} accessibilityRole="link" style={{ color: color.accent, fontWeight: "600" }}>{t("legal_terms_short")}</Text>
      </Text>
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

