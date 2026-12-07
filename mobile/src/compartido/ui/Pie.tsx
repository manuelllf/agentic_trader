import type { ReactNode } from "react";
import { Text } from "react-native";
import { useTema } from "@/compartido/tema/useTema";

/** Pie de un grupo (maqueta `.cu-pie`): 13/18 en gris, a 8 del grupo y con 16 de sangría; rojo si es un error. */
export function Pie({ children, mal = false }: { children: ReactNode; mal?: boolean }) {
  const { color } = useTema();
  return (
    <Text accessibilityRole={mal ? "alert" : "text"} style={{ color: mal ? color.bad : color.muted, fontSize: 13, lineHeight: 18, paddingHorizontal: 16, marginTop: 8 }}>
      {children}
    </Text>
  );
}
