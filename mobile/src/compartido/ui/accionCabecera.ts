import type { ReactNode } from "react";
import type { SFSymbol } from "expo-symbols";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";

/** Botón de cabecera. En iOS es un botón de la barra del sistema (símbolo SF); en Android dibuja `icono`. */
export type AccionCabecera = {
  clave: string;
  etiqueta: string;
  sf: SFSymbol;
  icono: (color: string) => ReactNode;
  onPress?: () => void;
  /** Si lo trae, el botón abre el menú del sistema con estas acciones. */
  menu?: AccionHoja[];
  /** Punto de aviso (la campana con avisos sin leer). */
  aviso?: boolean;
  /** Botón de texto en petróleo («Entrar»): se ve `etiqueta` en vez del símbolo. */
  texto?: boolean;
  deshabilitado?: boolean;
};
