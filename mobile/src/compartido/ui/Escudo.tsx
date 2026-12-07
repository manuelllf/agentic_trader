import { useId } from "react";
import Svg, { ClipPath, Defs, G, Path, Rect, Text as SvgText } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";
import { CASA, type ClaveCasa } from "./casas";
import { AJUSTE_GLIFO, BALDOSA, FORMAS, luminancia, type EscudoValor } from "./escudoDatos";

type Props = {
  nombre: string;
  valor: EscudoValor;
  tamano?: number;
  /** Las salas tienen una identidad fija: su círculo y su glifo oficial, sin importar el escudo guardado. */
  casa?: ClaveCasa | null;
  /** Dibuja el escudo en baldosa en vez de en su forma propia (listas). */
  baldosa?: boolean;
};

/**
 * Escudo de una estrategia, igual que en la web: forma, dibujo, dos colores y las iniciales.
 * Lo pinta con SVG en un cuadro de 40 × 40 y lo escala al tamaño pedido.
 */
export function Escudo({ nombre, valor, tamano = 34, casa = null, baldosa = false }: Props) {
  const id = `esc-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const { esquema } = useTema();
  const anilloOscuro = esquema === "oscuro";
  const seguro: EscudoValor = valor ?? { forma: "circulo", dibujo: "liso", color1: "#0B6E68", color2: "#0B6E68", iniciales: "" };
  const c1 = casa ? CASA[casa].color : seguro.color1 || "#0B6E68";
  const c2 = casa ? c1 : seguro.color2 || c1;
  const d = baldosa ? BALDOSA : FORMAS[seguro.forma] ?? FORMAS.circulo;
  const claro = luminancia(c1) > 0.4;
  const tinta = casa ? CASA[casa].tinta : claro ? "#111315" : "#FFFFFF";
  const halo = claro ? "rgba(255,255,255,0.6)" : "rgba(0,0,0,0.4)";
  const ini = (casa ? CASA[casa].glifo : seguro.iniciales || "").slice(0, 2);
  const ajuste = AJUSTE_GLIFO[ini];
  const tamanoLetra = (ini.length > 1 ? 14 : casa ? 21 : 19) * (ajuste?.escala ?? 1);
  // Mismo anillo que la web (--crest-ring de packages/tokens/css/liga-tokens.css).
  const anillo = anilloOscuro ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.14)";
  const liso = seguro.dibujo === "liso";

  return (
    <Svg width={tamano} height={tamano} viewBox="0 0 40 40" accessible accessibilityRole="image" accessibilityLabel={nombre}>
      {casa ? (
        <>
          <Rect x={1.5} y={1.5} width={37} height={37} rx={9} fill={c1} />
          <Rect x={4} y={4} width={32} height={32} rx={6.5} fill="none" stroke="#FFFFFF" strokeOpacity={0.24} strokeWidth={0.8} />
        </>
      ) : (
        <>
          <Defs>
            <ClipPath id={id}>
              <Path d={d} />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${id})`}>
            {valor.dibujo === "mitades" && (
              <>
                <Rect width={40} height={40} fill={c1} />
                <Rect x={20} width={20} height={40} fill={c2} />
              </>
            )}
            {valor.dibujo === "diagonal" && (
              <>
                <Rect width={40} height={40} fill={c1} />
                <Path d="M40 0V40H0Z" fill={c2} />
              </>
            )}
            {valor.dibujo === "franja" && (
              <>
                <Rect width={40} height={40} fill={c1} />
                <Rect x={14} width={12} height={40} fill={c2} />
              </>
            )}
            {liso && <Rect width={40} height={40} fill={c1} />}
          </G>
          <Path d={d} fill="none" stroke={anillo} strokeWidth={1.5} />
        </>
      )}
      {ini ? (
        <>
          {!liso && (
            <SvgText
              x={20}
              y={21.5 + (ajuste?.dy ?? 0)}
              textAnchor="middle"
              alignmentBaseline="middle"
              fontWeight="800"
              fontSize={tamanoLetra}
              fill={halo}
              stroke={halo}
              strokeWidth={3}
            >
              {ini}
            </SvgText>
          )}
          <SvgText
            x={20}
            y={21.5 + (ajuste?.dy ?? 0)}
            textAnchor="middle"
            alignmentBaseline="middle"
            fontWeight="800"
            fontSize={tamanoLetra}
            fill={tinta}
          >
            {ini}
          </SvgText>
        </>
      ) : null}
    </Svg>
  );
}
