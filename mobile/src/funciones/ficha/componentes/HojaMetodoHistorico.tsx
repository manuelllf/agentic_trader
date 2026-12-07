import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Fila } from "@/compartido/ui/Fila";
import { Hoja } from "@/compartido/ui/Hoja";
import { Lista } from "@/compartido/ui/Lista";
import type { EvidenciaFormacion } from "../modelo/tipos";

const ETIQUETA_PESO: Record<string, string> = {
  negocio: "app_ficha_nota_negocio",
  precio: "app_ficha_nota_precio",
  deuda: "app_ficha_nota_deuda",
  pronto: "app_ficha_nota_pronto",
  pregunta: "strategies_weight_question",
};

/** Hoja de método histórico usada cuando la receta cambió tras formar la cartera. */
export function HojaMetodoHistorico({
  formacion,
  visible,
  onCerrar,
}: {
  formacion: EvidenciaFormacion["formacion"];
  visible: boolean;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  const pesos = formacion.pesos ? Object.entries(formacion.pesos).filter(([, v]) => v > 0) : [];
  const totalPesos = pesos.reduce((s, [, v]) => s + v, 0) || 1;

  return (
    <Hoja visible={visible} titulo={t("ficha_metodo_historico")} onCerrar={onCerrar}>
      {formacion.idea ? (
        <View style={styles.bloque}>
          <Text style={[styles.mini, { color: color.muted }]}>{t("strategies_idea")}</Text>
          <Text style={[styles.texto, { color: color.ink }]}>{formacion.idea}</Text>
        </View>
      ) : null}
      {formacion.reglas.length > 0 && (
        <View style={styles.bloque}>
          <Text style={[styles.mini, { color: color.muted }]}>{t("app_ficha_reglas_h")}</Text>
          <Lista>
            {formacion.reglas.map((r) => (
              <Fila key={r.clave} titulo={r.titulo} subtitulo={r.detalle} />
            ))}
          </Lista>
        </View>
      )}
      {pesos.length > 0 && (
        <View style={styles.bloque}>
          <Text style={[styles.mini, { color: color.muted }]}>{t("strategies_priorities")}</Text>
          <Lista>
            {pesos.map(([k, v]) => (
              <Fila
                key={k}
                titulo={ETIQUETA_PESO[k] ? t(ETIQUETA_PESO[k]) : k}
                final={<Text style={[styles.valor, { color: color.muted }]}>{Math.round((v * 100) / totalPesos)}{"\u00A0"}%</Text>}
              />
            ))}
          </Lista>
        </View>
      )}
      <View style={styles.bloque}>
        <Text style={[styles.mini, { color: color.muted }]}>{t("ficha_reparto")}</Text>
        <Text style={[styles.texto, { color: color.ink2 }]}>
          {formacion.n_empresas !== null
            ? t("app_ficha_resumen_cartera", {
                count: formacion.n_empresas,
                allocation: formacion.reparto === "igual" ? t("strategies_equal_weights") : t("strategies_score_weights"),
                sectorLimit: formacion.max_por_sector
                  ? t("strategies_sector_limit", { count: formacion.max_por_sector })
                  : t("strategies_no_sector_limit"),
              })
            : t("strategies_evidence_recipe_unavailable")}
        </Text>
      </View>
    </Hoja>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 6 },
  mini: { fontSize: 13, lineHeight: 18 },
  texto: { fontSize: 15, lineHeight: 21 },
  valor: { fontSize: 16, fontVariant: ["tabular-nums"] },
});
