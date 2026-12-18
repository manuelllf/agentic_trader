import { Platform, View } from "react-native";
import { SymbolView, type SFSymbol } from "expo-symbols";
import Svg, { Circle, Path } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";

export type NombreIcono =
  | "panel"
  | "dosPasos"
  | "clave"
  | "avisos"
  | "idioma"
  | "descargar"
  | "borrar"
  | "metodo"
  | "aprender"
  | "legal"
  | "bug";

const SF: Record<NombreIcono, SFSymbol> = {
  panel: "square.grid.2x2",
  dosPasos: "checkmark.shield",
  clave: "key",
  avisos: "bell",
  idioma: "globe",
  descargar: "arrow.down.to.line",
  borrar: "trash",
  metodo: "questionmark.circle",
  aprender: "book",
  legal: "doc.text",
  bug: "ladybug",
};

/** Dibujos de la maqueta (`IC` en `vCuenta`), trazo de 1.9 en rejilla de 24 para Android y respaldo. */
function Dibujo({ nombre, color }: { nombre: NombreIcono; color: string }) {
  const trazo = { fill: "none", stroke: color, strokeWidth: 1.9, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (nombre) {
    case "panel": return <Path {...trazo} d="M4.5 5h6v8h-6zM13.5 5h6v4.5h-6zM13.5 12.5h6V19h-6zM4.5 16h6v3h-6z" />;
    case "dosPasos": return <Path {...trazo} d="M12 3.5 5.5 6v5.3c0 4 2.8 7.3 6.5 8.7 3.7-1.4 6.5-4.7 6.5-8.7V6z M9.2 12l2 2 3.7-3.8" />;
    case "clave": return <><Circle {...trazo} cx="8.5" cy="15.5" r="3.5" /><Path {...trazo} d="M11 13l7.5-7.5M15.5 8.5l2 2M13.5 10.5l1.5 1.5" /></>;
    case "avisos": return <Path {...trazo} d="M6.5 10a5.5 5.5 0 1 1 11 0c0 4.2 1.6 5.5 1.6 5.5H4.9S6.5 14.2 6.5 10Z M10.2 19a1.9 1.9 0 0 0 3.6 0" />;
    case "idioma": return <><Circle {...trazo} cx="12" cy="12" r="8" /><Path {...trazo} d="M4 12h16M12 4c2.2 2.2 3.2 4.9 3.2 8s-1 5.8-3.2 8c-2.2-2.2-3.2-4.9-3.2-8s1-5.8 3.2-8Z" /></>;
    case "descargar": return <Path {...trazo} d="M12 4.5v10M8 10.5l4 4 4-4M5.5 19h13" />;
    case "borrar": return <Path {...trazo} d="M5 7.5h14M9.5 7.5V5h5v2.5M7 7.5l.9 11.5h8.2L17 7.5" />;
    case "metodo": return <><Circle {...trazo} cx="12" cy="12" r="8" /><Path {...trazo} d="M9.7 9.6a2.4 2.4 0 1 1 3.3 2.2c-.6.3-1 .8-1 1.4v.5M12 16.5v.3" /></>;
    case "aprender": return <Path {...trazo} d="M4.5 6h5.5a2 2 0 0 1 2 2v11a2 2 0 0 0-2-2H4.5zM19.5 6H14a2 2 0 0 0-2 2v11a2 2 0 0 1 2-2h5.5z" />;
    case "legal": return <><Path {...trazo} d="M7 4h6.5L17.5 8v12H7z" /><Path {...trazo} d="M13.5 4v4h4M9.5 12.5h5.5M9.5 15.5h5.5" /></>;
    case "bug": return <><Path {...trazo} d="M8 9.5a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0z" /><Path {...trazo} d="M12 9.8V19M8.3 11 4.5 9.5M15.7 11 19.5 9.5M8.5 16.5 5 18.5M15.5 16.5 19 18.5M12 5.6V3.5M9.5 4.5 7.5 3M14.5 4.5 16.5 3" /></>;
  }
}

/** Baldosa tintada de 30 px (`.bal`), con SF Symbols en iOS y color semántico por bloque. */
export function IconoCuenta({ nombre, peligro = false }: { nombre: NombreIcono; peligro?: boolean }) {
  const { color } = useTema();
  const [fondo, tinta] = peligro
    ? [color.badBg, color.bad]
    : nombre === "dosPasos"
      ? [color.goodBg, color.good]
      : nombre === "clave"
        ? [color.brassBg, color.brass]
        : [color.accentBg, color.accent];

  const svg = (
    <Svg width={17} height={17} viewBox="0 0 24 24">
      <Dibujo nombre={nombre} color={tinta} />
    </Svg>
  );

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: fondo }}>
      {Platform.OS === "ios" ? (
        <SymbolView name={SF[nombre]} size={17} tintColor={tinta} weight="medium" fallback={svg} />
      ) : (
        svg
      )}
    </View>
  );
}
