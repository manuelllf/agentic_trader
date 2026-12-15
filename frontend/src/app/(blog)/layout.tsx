import type { ReactNode } from "react";
import IndicadorDeDesplazamiento from "@/components/IndicadorDeDesplazamiento";
import { CabeceraPublica } from "@/app/(liga)/_ui/CabeceraPublica";
import { PiePublico } from "@/app/(liga)/_ui/PiePublico";
import "./_blog/blog.css";

export default function BlogLayout({ children }: { children: ReactNode }) {
  return <div className="lg blog-publico">
    <IndicadorDeDesplazamiento />
    <CabeceraPublica />
    <div className="blog-contenido">{children}</div>
    <PiePublico />
  </div>;
}
