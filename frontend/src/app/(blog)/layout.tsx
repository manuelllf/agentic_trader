import type { ReactNode } from "react";
import IndicadorDeDesplazamiento from "@/components/IndicadorDeDesplazamiento";
import { CabeceraPublica } from "@/app/(liga)/_ui/CabeceraPublica";
import { PiePublico } from "@/app/(liga)/_ui/PiePublico";
import "./_blog/blog.css";
import { activosDisponibles } from "@/lib/liga/activos";

export default async function BlogLayout({ children }: { children: ReactNode }) {
  const conActivos = await activosDisponibles();
  return <div className="lg blog-publico">
    <IndicadorDeDesplazamiento />
    <CabeceraPublica />
    <div className="blog-contenido">{children}</div>
    <PiePublico conActivos={conActivos} />
  </div>;
}
