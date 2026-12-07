import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Escudo } from "@/compartido/ui/Escudo";
import { escudoDeApi } from "@/compartido/ui/escudoDatos";
import type { Miembro } from "../modelo/ranking";

const ANDROID = Platform.OS === "android";
const TAMANO = 34;
const MAX_VISIBLES = 5;

/** Pila de escudos solapados de los miembros (`.pe2`); al tocar abre la hoja de miembros. */
export function PilaEscudos({
  miembros,
  nombreLiga,
  alPulsar,
}: {
  miembros: readonly Miembro[];
  nombreLiga: string;
  alPulsar: () => void;
}) {
  const t = useTranslations();
  const { color } = useTema();
  if (miembros.length === 0) return null;

  const conEstrategia = miembros.filter((m) => m.estrategia !== null);
  const sinEstrategia = miembros.filter((m) => m.estrategia === null);
  const ordenados = [...conEstrategia, ...sinEstrategia];
  const sobran = ordenados.length > MAX_VISIBLES ? ordenados.length - (MAX_VISIBLES - 1) : 0;
  const visibles = sobran > 0 ? ordenados.slice(0, MAX_VISIBLES - 1) : ordenados;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("app_liga_privadas_miembros_de", { nombre: nombreLiga })}
      onPress={alPulsar}
      hitSlop={6}
      style={({ pressed }) => [styles.boton, !ANDROID && pressed && styles.pulsado]}
    >
      <View style={styles.pila}>
        {visibles.map((m, indice) => {
          const est = m.estrategia;
          if (est) {
            return (
              <View
                key={m.alias}
                style={[
                  styles.item,
                  styles.escudoMarco,
                  { borderColor: color.bg },
                  indice > 0 && styles.solape,
                ]}
              >
                <Escudo nombre={est.nombre} valor={escudoDeApi(est.escudo)} baldosa tamano={TAMANO} />
              </View>
            );
          }
          return (
            <View
              key={m.alias}
              style={[
                styles.item,
                styles.inicial,
                { backgroundColor: color.surface2, borderColor: color.bg },
                indice > 0 && styles.solape,
              ]}
            >
              <Text style={[styles.inicialTexto, { color: color.muted }]}>
                {(m.alias[0] ?? "?").toUpperCase()}
              </Text>
            </View>
          );
        })}
        {sobran > 0 && (
          <View style={[styles.item, styles.inicial, styles.solape, { backgroundColor: color.surface2, borderColor: color.bg }]}>
            <Text style={[styles.inicialTexto, { color: color.muted }]}>{`+${sobran}`}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  boton: { minHeight: 44, justifyContent: "center", paddingVertical: 4, flexShrink: 0 },
  pila: { flexDirection: "row", alignItems: "center" },
  item: { borderWidth: 2, overflow: "hidden" },
  escudoMarco: { borderRadius: 11 },
  solape: { marginLeft: -6 },
  inicial: {
    width: TAMANO + 4,
    height: TAMANO + 4,
    borderRadius: (TAMANO + 4) / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  inicialTexto: { fontSize: 13, fontWeight: "700" },
  pulsado: { opacity: 0.7 },
});
