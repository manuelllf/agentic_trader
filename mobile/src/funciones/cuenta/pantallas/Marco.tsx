import type { ReactNode } from "react";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";

export { Pie } from "@/compartido/ui/Pie";

type Props = {
  titulo: string;
  /** Acción a la derecha de la cabecera (Guardar, Listo…). Se desactiva con `desactivada`. */
  accion?: { texto: string; onPress: () => void; desactivada?: boolean };
  children: ReactNode;
  /** Las pantallas con pestañas abajo dejan sitio para la barra. */
  conBarra?: boolean;
};

/** Marco de las pantallas de Cuenta: cabecera nativa con volver, título, una acción opcional y el contenido. */
export function MarcoCuenta({ titulo, accion, children, conBarra = false }: Props) {
  return (
    <PaginaDetalle titulo={titulo} accion={accion} conBarra={conBarra}>
      {children}
    </PaginaDetalle>
  );
}
