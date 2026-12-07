import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { enLista, type IdiomaFrase } from "@/compartido/estrategia/frase";
import { useTema } from "@/compartido/tema/useTema";
import type { Catalogo, PropuestaItem } from "../modelo/tipos";

type Props = {
  items: PropuestaItem[];
  sinAplicar: string[];
  catalogo: Catalogo;
  alAlternar: (indice: number) => void;
};

/** Lista de reglas propuestas con casilla redonda y línea «Sin aplicar» (maqueta `.en`). */
export function ListaPropuesta({ items, sinAplicar, catalogo, alAlternar }: Props) {
  const t = useTranslations();
  const idioma: IdiomaFrase = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();

  return (
    <View>
      {items.map((item, idx) => {
        const def = catalogo.reglas.find((r) => r.clave === item.clave);
        const titulo = def?.titulo ?? item.clave;
        return (
          <Pressable
            key={`${item.clave}-${idx}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.activa }}
            accessibilityLabel={titulo}
            onPress={() => alAlternar(idx)}
            style={({ pressed }) => [
              styles.fila,
              idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
              pressed && { opacity: 0.72 },
            ]}
          >
            <View style={[styles.texto, !item.activa && { opacity: 0.5 }]}>
              <Text style={[styles.titulo, { color: color.ink }]}>{titulo}</Text>
              {item.detalle ? (
                <Text style={[styles.detalle, { color: color.muted }]}>{item.detalle}</Text>
              ) : null}
            </View>
            <View
              style={[
                styles.casilla,
                item.activa
                  ? { backgroundColor: color.btn }
                  : { borderWidth: 2, borderColor: color.line2 },
              ]}
            >
              {item.activa ? (
                <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke={color.btnInk} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="m5 12.5 4.5 4.5L19 7.5" />
                </Svg>
              ) : null}
            </View>
          </Pressable>
        );
      })}
      {sinAplicar.length > 0 && items.length > 0 ? (
        <Text style={[styles.sinAplicar, { color: color.muted, borderTopColor: color.line }]}>
          {t("app_crear_sin_aplicar", { lista: enLista(sinAplicar, idioma) })}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, minHeight: 54 },
  texto: { flex: 1, gap: 2 },
  titulo: { fontSize: 18, lineHeight: 24, fontWeight: "600" },
  detalle: { fontSize: 15, lineHeight: 20 },
  casilla: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  sinAplicar: { fontSize: 13, lineHeight: 18, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
