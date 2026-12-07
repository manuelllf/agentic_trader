import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Deslizador } from "@/compartido/ui/Deslizador";
import { Hoja } from "@/compartido/ui/Hoja";
import { Lista } from "@/compartido/ui/Lista";
import { Segmento } from "@/compartido/ui/Segmento";
import { PESO_PREGUNTA, porcentajes } from "../modelo/receta";
import type { Catalogo } from "../modelo/tipos";

// Los cuatro criterios de nota, con su título y su ayuda (copia de la web).
const NOTAS: Record<string, { titulo: string; ayuda: string }> = {
  negocio: { titulo: "builder_fundamentals", ayuda: "builder_fundamentals_help" },
  precio: { titulo: "builder_valuation", ayuda: "builder_valuation_help" },
  deuda: { titulo: "builder_financial_strength", ayuda: "builder_financial_strength_help" },
  pronto: { titulo: "builder_near_term_catalyst", ayuda: "builder_near_term_catalyst_help" },
};
const PRESETS = ["equilibrado", "negocio", "precio", "solidez"] as const;

/** Paso Criterios: cuánto pesa cada nota entre las empresas que cumplen tus reglas. */
export function PasoCriterios({ catalogo, pesos, alCambiar }: {
  catalogo: Catalogo;
  pesos: Record<string, number>;
  alCambiar: (pesos: Record<string, number>) => void;
}) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const [ayuda, setAyuda] = useState<string | null>(null);

  const claves = catalogo.pesos.claves.filter((k) => k !== PESO_PREGUNTA);
  const total = claves.reduce((suma, k) => suma + (pesos[k] ?? 0), 0);
  const porcentaje = porcentajes(claves, pesos);
  const maximo = catalogo.pesos.maximo ?? 50;
  const paso = catalogo.pesos.paso ?? 5;

  const presetActual = PRESETS.find((p) => {
    const preset = catalogo.presets[p];
    return !!preset && claves.every((k) => (pesos[k] ?? 0) === (preset[k] ?? 0));
  });

  return (
    <View style={{ gap: 16 }}>
      <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_criterios_bajada")}</Text>

      <Segmento
        opciones={PRESETS.filter((p) => catalogo.presets[p]).map((p) => ({ valor: p, texto: t(`builder_preset_${p}`) }))}
        valor={presetActual ?? null}
        alElegir={(p) => {
          const preset = catalogo.presets[p];
          if (preset) alCambiar({ ...preset, [PESO_PREGUNTA]: 0 });
        }}
      />

      <Lista>
        {claves.map((k, i) => {
          const nota = NOTAS[k];
          const titulo = nota ? t(nota.titulo) : catalogo.pesos.etiquetas[k] ?? k;
          return (
            <View key={k} style={[styles.bloque, { borderBottomColor: color.line }]}>
              <View style={styles.cabecera}>
                <View style={styles.titulo}>
                  <Text accessibilityRole="header" style={{ color: color.ink, fontSize: medidas.controlFont, fontWeight: "600" }}>{titulo}</Text>
                  {nota ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t("builder_criterio_info", { title: titulo })} onPress={() => setAyuda(k)} hitSlop={8}>
                      <Text style={{ color: color.accent, fontSize: 14, fontWeight: "600" }}>ⓘ</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={{ color: color.ink, fontSize: medidas.controlFont, fontVariant: ["tabular-nums"] }}>{porcentaje[i] ?? 0} %</Text>
              </View>
              <Deslizador
                etiqueta={titulo}
                min={0}
                max={maximo}
                paso={paso}
                valor={pesos[k] ?? 0}
                alCambiar={(v) => alCambiar({ ...pesos, [k]: v })}
              />
            </View>
          );
        })}
      </Lista>

      {total === 0 ? (
        <Text accessibilityRole="alert" style={{ color: color.bad, fontSize: medidas.infoSize }}>{t("builder_weight_zero_help")}</Text>
      ) : null}

      <Hoja
        visible={ayuda !== null}
        titulo={ayuda && NOTAS[ayuda] ? t(NOTAS[ayuda].titulo) : ""}
        onCerrar={() => setAyuda(null)}
      >
        {ayuda && NOTAS[ayuda] ? (
          <View style={{ gap: 10 }}>
            <Text style={{ color: color.ink2, fontSize: 16, lineHeight: 23 }}>{t(NOTAS[ayuda].ayuda)}</Text>
            <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("builder_criterio_escala")}</Text>
          </View>
        ) : null}
      </Hoja>
    </View>
  );
}

const styles = StyleSheet.create({
  bloque: { paddingVertical: 12, paddingHorizontal: 14, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  cabecera: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  titulo: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
});
