import type { ReactNode } from "react";
import IndicadorDeDesplazamiento from "@/components/IndicadorDeDesplazamiento";
import { CabeceraPublica } from "@/app/(liga)/_ui/CabeceraPublica";
import { PiePublico } from "@/app/(liga)/_ui/PiePublico";
import "./_criptico/criptico.css";
import { activosDisponibles } from "@/lib/liga/activos";

export default async function CripticoLayout({ children }: { children: ReactNode }) {
  const conActivos = await activosDisponibles();
  return <div className="lg criptico-publico">
    <IndicadorDeDesplazamiento />
    <CabeceraPublica />
    <div className="cr-contenido">{children}</div>
    <PiePublico conActivos={conActivos} />
  </div>;
}
