"use client";

// Encabezado de la columna de escritorio pintado con la semilla, sin esperar al paquete de la
// ficha: usa solo piezas que Liga ya tiene cargadas. Cuando el paquete llega, Liga monta la
// ficha entera en su sitio (mismo encabezado, sin salto).

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { useCacheLectura } from "@/lib/liga/cache";
import { cifraDesdeSemilla, claveSemilla, fichaDesdeSemilla, type SemillaFicha } from "@/lib/liga/ficha";
import { hayOrigenInterno } from "@/lib/liga/origen";
import { leerVolver } from "@/lib/liga/volver";
import { useMontado } from "@/lib/montado";
import { CabeceraApp } from "../_ui/CabeceraApp";
import { GraficaEsqueleto } from "../_ui/Esqueleto";
import { SelectorPeriodos } from "../_ui/GraficaRendimiento";
import type { Periodo } from "@/lib/liga/grafica";
import { CabezaFicha } from "../ficha/[id]/CabezaFicha";
import "../ficha/[id]/ficha.css";

export function FichaColumnaSemilla({
  id, alCargarPesada,
}: {
  id: string;
  alCargarPesada: () => void;
}) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const semilla = useCacheLectura<SemillaFicha>(claveSemilla(id));
  const montado = useMontado();
  const [leidaDe, setLeidaDe] = useState<string | null>(null);
  const [volver, setVolver] = useState<{ texto: string; ruta: string } | null>(null);
  if (montado && leidaDe !== id) {
    setLeidaDe(id);
    setVolver(leerVolver(id));
  }
  const [periodo, setPeriodo] = useState<Periodo>("total");
  const destino = volver?.texto ?? t("ficha_volver_liga");
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const atras = () => {
    if (pathname && hayOrigenInterno(pathname)) router.back();
    else router.push(rutaEnIdioma(volver?.ruta ?? "/liga", idioma));
  };

  useEffect(() => {
    let vivo = true;
    const temporizador = setTimeout(() => { if (vivo) alCargarPesada(); }, 4000);
    void import("../ficha/[id]/FichaContenido").then(() => {
      if (!vivo) return;
      clearTimeout(temporizador);
      alCargarPesada();
    }).catch(() => {});
    return () => { vivo = false; clearTimeout(temporizador); };
  }, [alCargarPesada]);

  const ficha = fichaDesdeSemilla(semilla, id);
  if (!ficha) return null;
  return (
    <>
      <CabeceraApp
        className="fi-cab"
        classDerecha="fi-capsula"
        sinCampana
        comoTitulo="p"
        titulo={ficha.nombre}
        volver={{
          etiqueta: t("ficha_volver_aria", { destino }),
          onClick: atras,
          className: "fi-atras",
          texto: destino,
        }}
      />
      <div className="fi-llega fi-movil">
        <CabezaFicha ficha={ficha} cifra={cifraDesdeSemilla(semilla)} />
        <div className="fi-graf-zona">
          <GraficaEsqueleto alto={176}
            selector={<SelectorPeriodos valor={periodo} onElegir={setPeriodo} />} />
        </div>
      </div>
    </>
  );
}
