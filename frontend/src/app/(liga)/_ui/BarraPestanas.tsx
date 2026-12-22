"use client";

import { Suspense, useLayoutEffect, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { usePathname } from "next/navigation";
import { EstadoEnlace } from "./EstadoEnlace";
import { PESTANAS, activaEn, etiquetaDe, indiceDePestana, terminarTransicion, useNavegacionLiga } from "./navegacionLiga";

export { indiceDePestana, navegarConTransicion, terminarTransicion } from "./navegacionLiga";

/** Va en el layout de la liga: cierra la transición en cada cambio de ruta, tenga o no barra. */
export function CierreDeTransicion() {
  const ruta = usePathname();
  useLayoutEffect(() => { terminarTransicion(); }, [ruta]);
  return null;
}

function BarraPestanasInterna() {
  const t = useTranslations();
  const { ruta, hrefDe, origenFicha, alAcercar, alClicar, pendienteDe } = useNavegacionLiga();
  const indice = indiceDePestana(PESTANAS.find((p) => activaEn(p.clave, ruta, origenFicha))?.clave ?? null);

  return (
    <nav className={`tabbar${indice === null ? " sin-activa" : ""}`} aria-label={t("common_secciones")}
      style={indice === null ? undefined : ({ "--indice": indice } as CSSProperties)}>
      <span className="barra-pastilla" aria-hidden="true" />
      {PESTANAS.map((p) => {
        const activa = activaEn(p.clave, ruta, origenFicha);
        const destino = hrefDe(p.clave, p.href);
        return (
          <Link key={p.clave} href={destino} prefetch={false} aria-current={activa ? "page" : undefined}
            onMouseEnter={alAcercar(p.clave, destino)} onFocus={alAcercar(p.clave, destino)}
            onTouchStart={alAcercar(p.clave, destino)}
            onClick={alClicar(destino, activa)}>
            <EstadoEnlace texto={t(etiquetaDe(p.clave, ruta))} icono={p.icono} pendiente={pendienteDe(destino)} />
          </Link>
        );
      })}
    </nav>
  );
}

/** useSearchParams exige un límite Suspense dentro de la propia barra. */
export function BarraPestanas() {
  return (
    <Suspense fallback={null}>
      <BarraPestanasInterna />
    </Suspense>
  );
}
