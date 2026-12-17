"use client";

// Al navegar sin recargar, el script del layout ya no corre: este componente reaplica el tema de la ruta.
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { aplicarTema, haySesionGuardada } from "@/lib/temaRuta";

export default function TemaRuta() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    const aplicar = () => aplicarTema(pathname, haySesionGuardada());
    aplicar();
    window.addEventListener("storage", aplicar);
    window.addEventListener("focus", aplicar);
    return () => {
      window.removeEventListener("storage", aplicar);
      window.removeEventListener("focus", aplicar);
    };
  }, [pathname]);
  return null;
}
