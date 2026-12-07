import { StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { prioridadDe } from "@/compartido/estrategia/frase";
import { useTema } from "@/compartido/tema/useTema";
import { Deslizador } from "@/compartido/ui/Deslizador";
import { Hoja } from "@/compartido/ui/Hoja";
import { Segmento } from "@/compartido/ui/Segmento";
import { PESO_PREGUNTA, porcentajes } from "../modelo/receta";
import type { Catalogo } from "../modelo/tipos";

const NOTAS: Record<string, { titulo: string; ayuda: string }> = {
  negocio: { titulo: "app_crear_nota_negocio", ayuda: "app_crear_nota_negocio_d" },
  precio: { titulo: "builder_valuation", ayuda: "builder_valuation_help" },
  deuda: { titulo: "builder_financial_strength", ayuda: "builder_financial_strength_help" },
  pronto: { titulo: "builder_near_term_catalyst", ayuda: "builder_near_term_catalyst_help" },
};

const PRESETS = [
  { clave: "equilibrado", texto: "app_crear_elige_ninguna" },
  { clave: "negocio", texto: "app_crear_elige_negocio" },
  { clave: "precio", texto: "app_crear_elige_precio" },
  { clave: "solidez", texto: "app_crear_elige_solidez" },
] as const;

type Props = {
  visible: boolean;
  catalogo: Catalogo;
  pesos: Record<string, number>;
  alCambiar: (pesos: Record<string, number>) => void;
  alCerrar: () => void;
};

/** Hoja «Prioridad» con presets y 4 deslizadores de peso (maqueta HOJ.ajuste("crit")). */
export function HojaPrioridad({ visible, catalogo, pesos, alCambiar, alCerrar }: Props) {
  const t = useTranslations();
  const { color } = useTema();
  const claves = catalogo.pesos.claves.filter((k) => k !== PESO_PREGUNTA);
  const total = claves.reduce((s, k) => s + (pesos[k] ?? 0), 0);
  const pcts = porcentajes(claves, pesos);
  const maximo = catalogo.pesos.maximo ?? 50;
  const paso = catalogo.pesos.paso ?? 5;
  const prioridad = prioridadDe(pesos);

  return (
    <Hoja visible={visible} titulo={t("app_crear_elige_prioridad")} onCerrar={alCerrar}>
      <View style={{ gap: 14 }}>
        <Text style={[styles.sub, { color: color.muted }]}>{t("builder_criterios_bajada")}</Text>

        <Segmento
          compacto
          opciones={PRESETS.filter((p) => catalogo.presets[p.clave]).map((p) => ({
            valor: p.clave,
            texto: t(p.texto),
          }))}
          valor={prioridad}
          alElegir={(clave) => {
            const preset = catalogo.presets[clave];
            if (preset) alCambiar({ ...preset, [PESO_PREGUNTA]: 0 });
          }}
        />

        {claves.map((k, i) => {
          const nota = NOTAS[k];
          const titulo = nota ? t(nota.titulo) : (catalogo.pesos.etiquetas[k] ?? k);
          return (
            <View key={k} style={{ gap: 4 }}>
              <View style={styles.cab}>
                <Text style={[styles.titulo, { color: color.ink }]}>{titulo}</Text>
                <Text style={[styles.pct, { color: color.ink }]}>{pcts[i] ?? 0} %</Text>
              </View>
              {nota ? <Text style={[styles.mini, { color: color.muted }]}>{t(nota.ayuda)}</Text> : null}
              <Deslizador
                etiqueta={titulo}
                min={0}
                max={maximo}
                paso={paso}
                valor={pesos[k] ?? 0}
                alCambiar={(v) => alCambiar({ ...pesos, [k]: v, [PESO_PREGUNTA]: 0 })}
              />
            </View>
          );
        })}

        {total === 0 ? (
          <Text accessibilityRole="alert" style={[styles.err, { color: color.bad }]}>
            {t("builder_weight_zero_help")}
          </Text>
        ) : null}
      </View>
    </Hoja>
  );
}

const styles = StyleSheet.create({
  sub: { fontSize: 15, lineHeight: 21 },
  cab: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  titulo: { fontSize: 17, fontWeight: "700" },
  pct: { fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  mini: { fontSize: 13, lineHeight: 18 },
  err: { fontSize: 15, lineHeight: 20 },
});
