"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { vestirDeApp } from "@/lib/temaRuta";
import { Marca } from "./Marca";
import "./bienvenida.css";

const MS_BIENVENIDA = 1500;

/** Deja que la bienvenida se vea entera aunque la sesión se abra en un instante. Se lanza al
 *  empezar el saludo y se espera al final, para que lo demás cargue dentro de ese rato. */
export function esperarBienvenida(): Promise<void> {
  return new Promise((listo) => setTimeout(listo, MS_BIENVENIDA));
}

/** Paso entre el acceso y la app. `alias` sin resolver (undefined) reserva el hueco del saludo. */
export function Bienvenida({ alias }: { alias: string | null | undefined }) {
  const t = useTranslations();
  // El salto a oscuro, si lo hay, ocurre aquí fundido y no al llegar.
  useEffect(() => vestirDeApp(), []);
  useEffect(() => {
    // Volver atrás puede devolver esta página congelada: se recarga para no quedarse en el saludo.
    const alVolver = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  }, []);
  return (
    <main className="bienvenida">
      <Marca className="bienvenida-marca" />
      <p className="bienvenida-saludo" role="status">
        {alias !== undefined && <span>{alias ? t("auth_hola", { alias }) : t("auth_bienvenida")}</span>}
      </p>
    </main>
  );
}
