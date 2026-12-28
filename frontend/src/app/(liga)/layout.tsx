import { SesionProvider } from "./_sesion/SesionContext";
import { RecordarOrigen } from "./_ui/CabeceraPagina";
import { CabeceraPublicaLiga, PiePublicoLiga } from "./_ui/MarcoPublicoLiga";
import { AvisoErrores } from "./_ui/AvisoErrores";
import { HaloAmbiental } from "./_ui/HaloAmbiental";
import { FondoLuz } from "./_ui/FondoLuz";
import { ProgresoCabecera } from "./_ui/ProgresoCabecera";
import "./_ui/luz.css";
import IndicadorDeDesplazamiento from "@/components/IndicadorDeDesplazamiento";
import { CierreDeTransicion } from "./_ui/BarraPestanas";
import PwaInstall from "@/components/PwaInstall";
import { textosInstalar } from "@/components/pwaTextos";
import type { Metadata } from "next";
import { activosDisponibles } from "@/lib/liga/activos";

// Todo lo de la liguilla vive dentro de .lg (liga.css, cargada en el layout raíz): sus tokens
// no llegan a las salas. `SesionProvider` resuelve sesión + perfil una sola vez aquí arriba: las
// pantallas de dentro (`page.tsx` de cada pestaña) lo leen de `useSesion()`, así cambiar de
// pestaña no repite `getSession`/`GET /liga/yo`.
// Nada de la liguilla se indexa por defecto: cada página pública lo activa con metadataCompartir.
export function generateMetadata(): Metadata {
  return { robots: { index: false, follow: false } };
}

export default async function LigaLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const conActivos = await activosDisponibles();
  return (
    <div className="lg">
      <HaloAmbiental base />
      <FondoLuz />
      {/* La cabecera recibe su material al bajar (DESIGN §6) en todas las pantallas de la liga. */}
      <IndicadorDeDesplazamiento />
      <ProgresoCabecera />
      <CierreDeTransicion />
      <SesionProvider>
        <RecordarOrigen />
        <CabeceraPublicaLiga />
        {children}
        <PiePublicoLiga conActivos={conActivos} />
        <AvisoErrores />
        <PwaInstall textos={await textosInstalar()} />
      </SesionProvider>
    </div>
  );
}
