"use client";

// Portada sin sesión (maqueta v31): cabecera pública, hero con garantías, globo y criba por estilos,
// tres referencias de la casa, semana, boletín, críptico y pie público. Con sesión lleva a /liga.

import { useEffect } from "react";
import { useLocale } from "next-intl";
import type { EstadoCriptico } from "@/lib/criptico/estado";
import type { PortadaDemo } from "@/lib/liga/portada";
import { useRedirigirSiHaySesion } from "../_sesion/SesionContext";
import { CabeceraPublica } from "../_ui/CabeceraPublica";
import { PiePublico } from "../_ui/PiePublico";
import { Demo } from "./Demo";
import {
  Banda, BoletinPortadaSeccion, Crucigrama, Hero, LigaSemana, PreguntasFrecuentes, ReferenciasCasa, Semana,
  SuscripcionBoletin, type ArticuloPortada,
} from "./Secciones";
import type { Idioma } from "./formato";
import "./portada.css";

type Props = {
  demo: PortadaDemo | null;
  criptico: EstadoCriptico;
  articulos?: ArticuloPortada[];
  conActivos?: boolean;
};

export function Portada({ demo, criptico, articulos = [], conActivos = true }: Props) {
  const sesion = useRedirigirSiHaySesion();
  const idioma: Idioma = useLocale() === "en" ? "en" : "es";

  // El aviso de sesión guardada oculta la portada hasta saber si hay que ir a la liga.
  useEffect(() => {
    if (sesion === "fuera") document.documentElement.removeAttribute("data-con-sesion");
  }, [sesion]);

  if (sesion === "dentro") return null;

  return (
    <div className="portada">
      <CabeceraPublica conSesion={false} />
      <main>
        <Hero total={demo?.total ?? null} idioma={idioma} />
        <Banda total={demo?.total ?? null} idioma={idioma} />
        <Demo datos={demo} idioma={idioma} />
        <LigaSemana idioma={idioma} />
        <ReferenciasCasa idioma={idioma} />
        <Semana semana={demo?.semana ?? null} idioma={idioma} />
        <PreguntasFrecuentes />
        {articulos.length > 0 && <BoletinPortadaSeccion articulos={articulos} idioma={idioma} />}
        <SuscripcionBoletin idioma={idioma} />
        {criptico && <Crucigrama criptico={criptico} idioma={idioma} />}
      </main>
      <PiePublico conActivos={conActivos} />
    </div>
  );
}
