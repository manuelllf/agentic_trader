"use client";

// La cabecera y el pie públicos dentro de la liga: solo en sus páginas públicas, y con la sesión para cambiar Entrar por Cuenta.
import { usePathname } from "next/navigation";
import { useSesion } from "../_sesion/SesionContext";
import { CabeceraPublica } from "./CabeceraPublica";
import { conMarcoPublico } from "./enlacesPublicos";
import { PiePublico } from "./PiePublico";

export function CabeceraPublicaLiga() {
  const { estado } = useSesion();
  const publica = conMarcoPublico(usePathname() ?? "/");
  return publica ? <CabeceraPublica conSesion={estado === "dentro"} /> : null;
}

export function PiePublicoLiga() {
  return conMarcoPublico(usePathname() ?? "/") ? <PiePublico /> : null;
}
