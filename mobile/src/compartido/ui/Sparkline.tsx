import Svg, { Path } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";

type Props = { valores: string[]; ancho?: number; alto?: number };

/** Trazo de la evolución de una estrategia. Sin datos no pinta nada (no inventa una línea). */
export function Sparkline({ valores, ancho = 64, alto = 22 }: Props) {
  const { color } = useTema();
  const nums = valores.map(Number).filter((n) => Number.isFinite(n));
  if (nums.length < 2) return null;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const rango = max - min || 1;
  const paso = ancho / (nums.length - 1);
  const d = nums
    .map((n, i) => `${i === 0 ? "M" : "L"}${(i * paso).toFixed(1)} ${(alto - ((n - min) / rango) * alto).toFixed(1)}`)
    .join(" ");
  return (
    <Svg width={ancho} height={alto} accessible={false}>
      <Path d={d} fill="none" stroke={color.good} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}
