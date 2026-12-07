import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Escudo } from "./Escudo";
import { Segmento } from "./Segmento";
import { PALETA, luminancia, type DibujoEscudo, type EscudoValor, type FormaEscudo } from "./escudoDatos";

const FORMAS: readonly { valor: FormaEscudo; etiqueta: string }[] = [
  { valor: "circulo", etiqueta: "app_forma_circulo" },
  { valor: "escudo", etiqueta: "app_forma_escudo" },
  { valor: "hexagono", etiqueta: "app_forma_hexagono" },
];
const DIBUJOS: readonly { valor: DibujoEscudo; etiqueta: string }[] = [
  { valor: "liso", etiqueta: "app_dibujo_liso" },
  { valor: "mitades", etiqueta: "app_dibujo_mitades" },
  { valor: "diagonal", etiqueta: "app_dibujo_diagonal" },
  { valor: "franja", etiqueta: "app_dibujo_franja" },
];

type Props = { nombre: string; valor: EscudoValor; alCambiar: (valor: EscudoValor) => void; tamano?: number };

/** Editor del escudo: vista previa, forma, dibujo, colores e iniciales. Igual para Crear y para Editar. */
export function EditorEscudo({ nombre, valor, alCambiar, tamano = 72 }: Props) {
  const t = useTranslations();
  const { color, medidas } = useTema();
  const ini = valor.iniciales ?? "";
  const tinta = luminancia(valor.color1) > 0.4 ? "builder_iniciales_tinta_oscura" : "builder_iniciales_tinta_clara";

  return (
    <View style={styles.caja}>
      <View style={styles.vista}>
        <Escudo nombre={nombre || "?"} valor={valor} tamano={tamano} />
      </View>

      <Campo etiqueta={t("app_editar_forma")}>
        <Segmento
          opciones={FORMAS.map((f) => ({ valor: f.valor, texto: t(f.etiqueta) }))}
          valor={valor.forma}
          alElegir={(forma) => alCambiar({ ...valor, forma })}
        />
      </Campo>

      <Campo etiqueta={t("app_editar_dibujo")}>
        <Segmento
          opciones={DIBUJOS.map((d) => ({ valor: d.valor, texto: t(d.etiqueta) }))}
          valor={valor.dibujo}
          alElegir={(dibujo) => alCambiar({ ...valor, dibujo, color2: dibujo === "liso" ? valor.color1 : valor.color2 })}
        />
      </Campo>

      <Campo etiqueta={t("app_editar_colores")}>
        <Muestras
          etiqueta={t("builder_primary_color")}
          seleccionado={valor.color1}
          alElegir={(c) => alCambiar({ ...valor, color1: c, color2: valor.dibujo === "liso" ? c : valor.color2 })}
        />
        {valor.dibujo !== "liso" && (
          <Muestras
            etiqueta={t("builder_secondary_color")}
            seleccionado={valor.color2 ?? valor.color1}
            alElegir={(c) => alCambiar({ ...valor, color2: c })}
          />
        )}
      </Campo>

      <Campo etiqueta={t("app_editar_iniciales")}>
        <TextInput
          value={ini}
          onChangeText={(v) => alCambiar({ ...valor, iniciales: v.toUpperCase().replace(/[^A-ZÑ0-9]/g, "").slice(0, 2) })}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={2}
          placeholder="AB"
          accessibilityLabel={t("app_editar_iniciales")}
          style={[styles.campo, { color: color.ink, backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}
        />
        <Text style={{ color: color.muted, fontSize: 13 }}>{t(tinta)}</Text>
      </Campo>
    </View>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  const { color } = useTema();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: color.muted, fontSize: 13, fontWeight: "600" }}>{etiqueta}</Text>
      {children}
    </View>
  );
}

function Muestras({ etiqueta, seleccionado, alElegir }: { etiqueta: string; seleccionado: string; alElegir: (c: string) => void }) {
  const { color } = useTema();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: color.muted, fontSize: 12 }}>{etiqueta}</Text>
      <View style={styles.paleta}>
        {PALETA.map((c) => (
          <Pressable
            key={c}
            accessibilityRole="button"
            accessibilityLabel={c}
            accessibilityState={{ selected: c === seleccionado }}
            onPress={() => alElegir(c)}
            style={[styles.muestra, { backgroundColor: c, borderColor: c === seleccionado ? color.accent : "transparent" }]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { gap: 18 },
  vista: { alignItems: "center" },
  campo: { minHeight: 48, paddingHorizontal: 14, fontSize: 17 },
  paleta: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  muestra: { width: 36, height: 36, borderRadius: 18, borderWidth: 3 },
});
