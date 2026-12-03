import { StyleSheet, Text, View } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

type Props = { nombre: string };

/**
 * Marcador de las rutas que aún no tienen pantalla (se llenan en F4 a F11). Solo se ve en desarrollo;
 * en producción la ruta queda en blanco y no muestra texto sin traducir.
 */
export function PantallaVacia({ nombre }: Props) {
  const { color } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      {__DEV__ && <Text style={{ color: color.muted }}>{nombre}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({ caja: { flex: 1, alignItems: "center", justifyContent: "center" } });
