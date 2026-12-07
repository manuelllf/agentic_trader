import { ScrollView, Text, View } from "react-native";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "./Boton";
import { Cabecera } from "./Cabecera";
import { Escudo } from "./Escudo";
import { Esqueleto } from "./Esqueleto";
import { Fila } from "./Fila";
import { Lista } from "./Lista";
import { Pildora } from "./Pildora";
import { Vacio } from "./Vacio";
import { useColumnas } from "./columnas";

/** Catálogo de componentes. Solo existe en desarrollo: la ruta redirige en producción. */
export function Catalogo() {
  const { color, medidas } = useTema();
  const { mostrar } = useToast();
  const columnas = useColumnas();
  return (
    <ScrollView contentContainerStyle={{ padding: 24, gap: 20, backgroundColor: color.bg }}>
      <Cabecera titulo="Catálogo" />
      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
        {`Esquema: ${columnas > 1 ? "dos columnas" : "una columna"} (ancho disponible)`}
      </Text>
      <Boton texto="Principal" onPress={() => mostrar({ texto: "Aviso de prueba", deshacer: () => {} })} />
      <Boton texto="Deshabilitado" onPress={() => {}} deshabilitado />
      <Lista>
        <Fila titulo="Escudo y fila" subtitulo="Subtítulo de ejemplo" final={<Escudo nombre="Vennett" valor={{ forma: "escudo", dibujo: "mitades", color1: "#0B6E68", color2: "#B5602A", iniciales: "VE" }} />} alPulsar={() => {}} />
        <Fila titulo="Pastilla" final={<Pildora texto="+1,2 %" tono="bien" />} />
        <Fila titulo="Pastilla mala" final={<Pildora texto="-0,8 %" tono="mal" />} />
      </Lista>
      <View style={{ gap: 8 }}>
        <Esqueleto alto={20} ancho="60%" />
        <Esqueleto alto={14} />
      </View>
      <Vacio titulo="Aún no hay nada" texto="Texto que explica qué aparecerá aquí." />
    </ScrollView>
  );
}
