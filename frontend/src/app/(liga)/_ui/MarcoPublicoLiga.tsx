"use client";

// La cabecera y el pie públicos dentro de la liga: solo en sus páginas públicas, y con la sesión para cambiar Entrar por Cuenta.
import { usePathname } from "next/navigation";
import { useSesion } from "../_sesion/SesionContext";
import { CabeceraPublica } from "./CabeceraPublica";
import { conMarcoPublico, esClasificacion } from "./enlacesPublicos";
import { PiePublico } from "./PiePublico";

export function CabeceraPublicaLiga() {
  const { estado } = useSesion();
  const pathname = usePathname() ?? "/";
  if (conMarcoPublico(pathname)) return <CabeceraPublica conSesion={estado === "dentro"} />;
  return esClasificacion(pathname) && estado !== "dentro" ? <CabeceraPublica enLiga /> : null;
}

export function PiePublicoLiga({ conActivos = true }: { conActivos?: boolean }) {
  return conMarcoPublico(usePathname() ?? "/") ? <PiePublico conActivos={conActivos} /> : null;
}
