import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";
import { marcarFragmentos } from "../modelo/propuesta";

type Props = {
  frase: string;
  fragmentos?: readonly (string | null | undefined)[];
};

/**
 * Frase del usuario con los fragmentos aplicados resaltados (maqueta `.dicho mark`). Va palabra a palabra
 * porque un `Text` anidado no redondea su fondo.
 */
export function FraseMarcada({ frase, fragmentos }: Props) {
  const { color } = useTema();
  if (!fragmentos || fragmentos.length === 0) {
    return <Text style={[styles.dicho, { color: color.ink2 }]}>{frase}</Text>;
  }
  const palabras = marcarFragmentos(frase, fragmentos).flatMap((seg) => {
    const trozos = seg.texto.match(/\s*\S+\s*/g) ?? [];
    return trozos.map((texto, i) => ({
      texto,
      marcado: seg.marcado,
      primera: i === 0,
      ultima: i === trozos.length - 1,
    }));
  });
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={frase} style={styles.linea}>
      {palabras.map((p, i) => (
        <View
          key={i}
          style={[
            styles.palabra,
            p.marcado && { backgroundColor: color.accentBg },
            p.marcado && p.primera && styles.primera,
            p.marcado && p.ultima && styles.ultima,
          ]}
        >
          <Text style={[styles.dicho, styles.alta, { color: p.marcado ? color.ink : color.ink2 }]}>{p.texto}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  linea: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
  dicho: { fontSize: 24, lineHeight: 34, fontWeight: "600", letterSpacing: -0.35 },
  alta: { lineHeight: 30 },
  palabra: { height: 32, justifyContent: "center" },
  primera: { borderTopLeftRadius: 7, borderBottomLeftRadius: 7, paddingLeft: 5, marginLeft: -3 },
  ultima: { borderTopRightRadius: 7, borderBottomRightRadius: 7, paddingRight: 5, marginRight: -3 },
});
