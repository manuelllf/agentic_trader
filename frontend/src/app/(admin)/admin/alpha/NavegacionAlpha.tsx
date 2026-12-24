"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Marca } from "@/app/(liga)/_ui/Marca";
import { SECCIONES, type SeccionAlpha } from "./vistas";

const TRAZOS: Record<SeccionAlpha, string> = {
  ahora: '<circle cx="12" cy="12" r="3.4"/><path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5M12 20.5A8.5 8.5 0 0 1 3.5 12"/>',
  diario: '<path d="M7 4.5h10A1.5 1.5 0 0 1 18.5 6v12a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 18V6A1.5 1.5 0 0 1 7 4.5Z"/><path d="M9 9h6M9 12.5h6M9 16h3.5"/>',
  tesis: '<path d="M4.5 18.5 10 12l3.5 3.5 6-8"/><path d="M15.5 7.5h4v4"/>',
  mente: '<path d="M12 4a6 6 0 0 1 6 6c0 2.3-1.3 4.3-3.2 5.3L14.5 17.5h-5l-.3-2.2A6 6 0 0 1 12 4Z"/><path d="M10 20.5h4"/>',
  sistema: '<path d="M4.5 8h8M17.5 8h2M4.5 16h2M11.5 16h8"/><circle cx="15" cy="8" r="2.4"/><circle cx="9" cy="16" r="2.4"/>',
};

const TRAZO_CHAT = '<path d="M12 4.5c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.900-.4L4.500 20l1.300-3.600C4.400 15.100 3.500 13.400 3.500 11.500c0-3.900 3.800-7 8.500-7Z"/>';

function Icono({ seccion }: { seccion: SeccionAlpha }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: TRAZOS[seccion] }} />
  );
}

/** La navegación de la sala: barra inferior en el móvil y raíl lateral desde 1024 px.
 *  El raíl vuelve a Vennett con la marca y enlaza Omega; en el móvil vuelve la cabecera del panel. */
export default function NavegacionAlpha({ seccion, onSeccion, onPreguntar }: { seccion: SeccionAlpha; onSeccion: (s: SeccionAlpha) => void; onPreguntar: () => void }) {
  const t = useTranslations();
  const aria = t("pnl_agente_nav_aria");
  return (
    <>
      <nav className="pa-nav-movil" aria-label={aria}>
        {SECCIONES.map(s => (
          <button key={s} type="button" className="pa-nav-item" aria-current={seccion === s ? "page" : undefined}
            onClick={() => onSeccion(s)}>
            <Icono seccion={s} /><span>{t(`pnl_agente_nav_${s}`)}</span>
          </button>
        ))}
      </nav>
      <aside className="pa-rail">
        <Link href="/admin" className="pa-marca" aria-label={t("admin_pnl_sala_vennett")}><Marca /></Link>
        <nav aria-label={aria}>
          {SECCIONES.map(s => (
            <button key={s} type="button" aria-current={seccion === s ? "page" : undefined} onClick={() => onSeccion(s)}>
              <Icono seccion={s} />{t(`pnl_agente_nav_${s}`)}
            </button>
          ))}
        </nav>
        <button type="button" className="pa-rail-preguntar" onClick={onPreguntar}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: TRAZO_CHAT }} />{t("pnl_agente_chat_abrir")}
        </button>
        <div className="pa-rail-pie">
          <Link href="/admin">{t("admin_pnl_sala_vennett")}</Link>
          <Link href="/admin/omega">{t("admin_pnl_sala_omega")}</Link>
        </div>
      </aside>
    </>
  );
}
