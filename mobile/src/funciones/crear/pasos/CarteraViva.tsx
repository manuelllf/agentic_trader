import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { BaldosaTicker } from "@/compartido/ui/TituloPagina";
import { textoAviso } from "../modelo/avisos";
import { porcentajeSimple } from "../modelo/receta";
import type { EmpresaElegida, PreviewSeleccion } from "../modelo/tipos";

const ETIQUETA_CRITERIO: Record<string, string> = {
  negocio: "builder_fundamentals",
  precio: "builder_valuation",
  deuda: "builder_financial_strength",
  pronto: "builder_near_term_catalyst",
};

function mejorCriterio(notas: Record<string, number | null> | null | undefined): string | null {
  if (!notas) return null;
  let mejor: [string, number] | null = null;
  for (const [k, v] of Object.entries(notas)) {
    if (v != null && ETIQUETA_CRITERIO[k] && (!mejor || v > mejor[1])) mejor = [k, v];
  }
  return mejor ? ETIQUETA_CRITERIO[mejor[0]] ?? null : null;
}

/** Cómo se ve la cartera de hoy: las empresas que entran, su peso y los avisos del cálculo. */
export function CarteraViva({ previa, sectores, nEmpresas }: {
  previa: PreviewSeleccion | null;
  sectores: Record<string, string>;
  nEmpresas?: number;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color, medidas } = useTema();
  if (!previa) return <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("builder_cartera_viva_vacia")}</Text>;

  const avisos = (previa.avisos ?? [])
    .map((a) => textoAviso(a, t, (n) => porcentajeSimple(n, locale)))
    .filter((x): x is string => !!x);

  return (
    <View style={{ gap: 12 }}>
      {previa.elegidas.length === 0 ? (
        <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{t("builder_cartera_ninguna")}</Text>
      ) : (
        <ListaElegidas elegidas={previa.elegidas} sectores={sectores} nEmpresas={nEmpresas} />
      )}
      {avisos.map((texto) => (
        <Text key={texto} style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>{texto}</Text>
      ))}
      <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{t("builder_cartera_viva_pie")}</Text>
    </View>
  );
}

/** Lista de empresas elegidas con baldosa de ticker, nota destacada, peso y huecos en caja. */
export function ListaElegidas({ elegidas, sectores, nEmpresas, alQuitar, alElegir }: {
  elegidas: EmpresaElegida[];
  sectores: Record<string, string>;
  nEmpresas?: number;
  alQuitar?: (ticker: string) => void;
  alElegir?: (ticker: string) => void;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const huecos = nEmpresas !== undefined ? Math.max(0, nEmpresas - elegidas.length) : 0;
  const efectivo = Math.max(0, 100 - elegidas.reduce((s, e) => s + Number(e.peso ?? 0), 0));

  return (
    <Lista sangria={68}>
      {elegidas.map((e) => {
        const destaca = mejorCriterio(e.notas);
        const sub = [
          e.sector ? sectores[e.sector] ?? e.sector : t("builder_no_sector"),
          destaca ? t("app_crear_destaca", { criterio: t(destaca) }) : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <Fila
            key={e.ticker}
            fuerte
            inicio={<BaldosaTicker ticker={e.ticker} />}
            titulo={e.nombre ?? e.ticker}
            subtitulo={sub}
            alPulsar={alElegir ? () => alElegir(e.ticker) : undefined}
            final={
              <View style={styles.final}>
                <Text style={{ color: color.ink, fontSize: 15, fontVariant: ["tabular-nums"] }}>{porcentajeSimple(e.peso, locale)}</Text>
                {alQuitar ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${t("builder_change_company")} ${e.ticker}`} onPress={() => alQuitar(e.ticker)} hitSlop={8}>
                    <Text style={{ color: color.accent, fontSize: 14, fontWeight: "600" }}>{t("builder_change_company")}</Text>
                  </Pressable>
                ) : null}
              </View>
            }
          />
        );
      })}
      {huecos > 0 && (
        <Fila
          titulo={t("app_crear_huecos_caja", { n: huecos })}
          subtitulo={t("app_crear_huecos_caja_sub")}
          final={<Text style={{ color: color.muted, fontSize: 15, fontVariant: ["tabular-nums"] }}>{porcentajeSimple(efectivo, locale)}</Text>}
        />
      )}
    </Lista>
  );
}

/** Un bloque de texto con título, para las secciones de los pasos. */
export function Bloque({ titulo, derecha, children }: { titulo: string; derecha?: string; children: ReactNode }) {
  const { color, medidas } = useTema();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 }}>
        <Text style={{ color: color.muted, fontSize: medidas.infoSize, fontWeight: "600" }}>{titulo}</Text>
        {derecha ? <Text style={{ color: color.muted, fontSize: medidas.infoSize, fontWeight: "600" }}>{derecha}</Text> : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  final: { flexDirection: "row", alignItems: "center", gap: 12 },
});
