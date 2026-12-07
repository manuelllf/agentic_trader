import Svg, { Path } from "react-native-svg";
import { useTema } from "@/compartido/tema/useTema";
import type { Tono } from "@/compartido/ui/Pildora";

type Props = { valores: string[]; ancho?: number; alto?: number; tono?: Tono };

/** Trazo de la evolución de una estrategia. Sin datos no pinta nada (no inventa una línea). */
export function Sparkline({ valores, ancho = 64, alto = 22, tono }: Props) {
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
  const primero = nums[0] ?? 0;
  const ultimo = nums[nums.length - 1] ?? 0;
  const tonoEfectivo: Tono = tono ?? (ultimo > primero ? "bien" : ultimo < primero ? "mal" : "neutro");
  const trazo = tonoEfectivo === "bien" ? color.good : tonoEfectivo === "mal" ? color.bad : color.muted;
  return (
    <Svg width={ancho} height={alto} accessible={false}>
      <Path d={d} fill="none" stroke={trazo} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );
}
