import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Hoja } from "@/compartido/ui/Hoja";
import { Lista } from "@/compartido/ui/Lista";
import { porcentajeSimple } from "../modelo/receta";
import type { EmpresaElegida } from "../modelo/tipos";

// Los cuatro criterios de nota, con su título (como en Criterios y en la web).
const CRITERIOS: { clave: string; titulo: string; corta: string }[] = [
  { clave: "negocio", titulo: "builder_fundamentals", corta: "builder_nota_corta_negocio" },
  { clave: "precio", titulo: "builder_valuation", corta: "builder_nota_corta_precio" },
  { clave: "deuda", titulo: "builder_financial_strength", corta: "builder_nota_corta_deuda" },
  { clave: "pronto", titulo: "builder_near_term_catalyst", corta: "builder_nota_corta_pronto" },
];

/** Una empresa de la cartera: peso, por qué entra con sus cuatro notas y el cambio por otra (como la web y la maqueta). */
export function HojaEmpresa({ empresa, sectores, alCambiar, onCerrar }: {
  empresa: EmpresaElegida | undefined;
  sectores: Record<string, string>;
  alCambiar: (ticker: string) => void;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();

  const sector = empresa?.sector ? sectores[empresa.sector] ?? empresa.sector : t("builder_no_sector");
  const mejor = CRITERIOS.find((c) => c.clave === empresa?.mejor);
  const porque = empresa && empresa.nota != null && mejor
    ? t("builder_empresa_porque_texto", { score: Math.round(empresa.nota), criterion: t(mejor.corta) })
    : empresa?.porque ?? "";

  return (
    <Hoja visible={empresa !== undefined} titulo={empresa?.nombre ?? empresa?.ticker ?? ""} accion={t("builder_listo")} onCerrar={onCerrar}>
      {empresa ? (
        <View style={{ gap: 14 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{empresa.ticker} · {sector}</Text>
            <Text style={{ color: color.ink, fontSize: 40, fontWeight: "700", letterSpacing: -0.8, fontVariant: ["tabular-nums"] }}>{porcentajeSimple(empresa.peso, locale)}</Text>
            <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("builder_empresa_de_cartera")}</Text>
          </View>

          <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 4 }}>{t("builder_empresa_porque")}</Text>
          <Lista>
            <View style={{ paddingVertical: 14, gap: 12 }}>
              <Text style={{ color: color.ink2, fontSize: medidas.controlFont, lineHeight: 22 }}>{porque}</Text>
              {empresa.notas
                ? CRITERIOS.filter((c) => empresa.notas?.[c.clave] != null).map((c) => {
                  const valor = Math.max(0, Math.min(100, empresa.notas?.[c.clave] ?? 0));
                  return (
                    <View key={c.clave} style={styles.nota}>
                      <Text style={{ color: color.ink2, fontSize: medidas.infoSize, width: 118 }}>{t(c.titulo)}</Text>
                      <View style={[styles.riel, { backgroundColor: color.surface2 }]}>
                        <View style={{ width: `${valor}%`, height: 6, borderRadius: 3, backgroundColor: color.accent }} />
                      </View>
                      <Text style={{ color: color.ink, fontSize: medidas.infoSize, width: 28, textAlign: "right", fontVariant: ["tabular-nums"] }}>{valor}</Text>
                    </View>
                  );
                })
                : null}
            </View>
          </Lista>

          <Lista>
            <Pressable accessibilityRole="button" onPress={() => { alCambiar(empresa.ticker); onCerrar(); }} style={styles.accion}>
              <Text style={{ color: color.accent, fontSize: medidas.controlFont, fontWeight: "600" }}>{t("builder_cambiar_por_otra")}</Text>
            </Pressable>
          </Lista>
          <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_cambiar_pie", { ticker: empresa.ticker })}</Text>
        </View>
      ) : null}
    </Hoja>
  );
}

const styles = StyleSheet.create({
  nota: { flexDirection: "row", alignItems: "center", gap: 10 },
  riel: { flex: 1, height: 6, borderRadius: 3, overflow: "hidden" },
  accion: { minHeight: 48, alignItems: "center", justifyContent: "center" },
});
