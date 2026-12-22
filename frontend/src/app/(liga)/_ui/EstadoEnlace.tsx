"use client";

import { useTranslations } from "next-intl";
import { useLinkStatus } from "next/link";

/** Next controla el estado real del enlace: no hay temporizadores ni espera artificial.
 *  El clic con transición intercepta el enlace, así que quien lo hace pasa su propio pendiente. */
export function EstadoEnlace({ texto, icono, claseEtiqueta, pendiente }: { texto: string; icono: React.ReactNode; claseEtiqueta?: string; pendiente?: boolean }) {
  const t = useTranslations();
  const { pending } = useLinkStatus();
  const activo = pendiente ?? pending;

  return (
    <span className="tab-contenido" aria-busy={activo || undefined}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {icono}
      </svg>
      <span className={`tab-texto${claseEtiqueta ? ` ${claseEtiqueta}` : ""}`} data-pending={activo || undefined}>
        {texto}
        {activo && <span className="tab-pendiente" aria-hidden="true" />}
      </span>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {activo ? t("common_abriendo", { texto }) : ""}
      </span>
    </span>
  );
}

/** El mismo estado pendiente sin contenido propio, para filas que ya pintan su icono y texto (menú lateral). */
export function EstadoPendiente({ texto, pendiente }: { texto: string; pendiente?: boolean }) {
  const t = useTranslations();
  const { pending } = useLinkStatus();
  const activo = pendiente ?? pending;
  return (
    <span className="tab-contenido" aria-busy={activo || undefined}>
      {activo && <span className="tab-pendiente" aria-hidden="true" />}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {activo ? t("common_abriendo", { texto }) : ""}
      </span>
    </span>
  );
}
