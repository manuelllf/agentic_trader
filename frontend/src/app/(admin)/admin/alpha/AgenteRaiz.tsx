"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { useFijarAccionCabecera } from "../_panel/AccionCabecera";
import Chat from "./Chat";
import { Pagina } from "./Comun";
import NavegacionAlpha from "./NavegacionAlpha";
import VistaControl from "./VistaControl";
import VistaDiario from "./VistaDiario";
import VistaHoy from "./VistaHoy";
import VistaAgente from "./VistaAgente";
import VistaTesis from "./VistaTesis";
import { seccionDe, type SeccionAlpha, type SubDiario } from "./vistas";

const ICO_CHAT = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4.5c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.900-.4L4.500 20l1.300-3.600C4.400 15.100 3.500 13.400 3.500 11.500c0-3.900 3.800-7 8.500-7Z" />
  </svg>
);

/** Raíz de la sala: cinco secciones bajo la navegación propia. La sección queda en la dirección
 *  (?s=diario; los antiguos ?v=hoy|informes|agente|control siguen valiendo). */
export default function AgenteRaiz({ inicial = "ahora", subInicial = "decisiones" }: {
  inicial?: SeccionAlpha; subInicial?: SubDiario;
}) {
  const t = useTranslations();
  const [seccion, setSeccion] = useState<SeccionAlpha>(inicial);
  const [chatAbierto, setChatAbierto] = useState(false);
  const abrirChat = useCallback(() => setChatAbierto(true), []);
  const cerrarChat = useCallback(() => setChatAbierto(false), []);
  const cambiar = (s: SeccionAlpha) => {
    setSeccion(s);
    try { window.history.replaceState(null, "", s === "ahora" ? "/admin/alpha" : `/admin/alpha?s=${s}`); } catch { /* sin historial */ }
  };

  // El botón de preguntar vive en la cabecera del marco, arriba a la derecha, como en la maqueta.
  const fijarAccion = useFijarAccionCabecera();
  useEffect(() => {
    fijarAccion(
      <button type="button" className="pnl-cab-accion" aria-label={t("pnl_agente_chat_titulo")} aria-haspopup="dialog" aria-expanded={chatAbierto} onClick={abrirChat}>{ICO_CHAT}</button>,
    );
  }, [fijarAccion, chatAbierto, abrirChat, t]);
  useEffect(() => () => fijarAccion(null), [fijarAccion]);

  useEffect(() => {
    const alHistorial = () => {
      const p = new URLSearchParams(window.location.search);
      setSeccion(seccionDe(p.get("s") ?? p.get("v") ?? undefined));
    };
    window.addEventListener("popstate", alHistorial);
    return () => window.removeEventListener("popstate", alHistorial);
  }, []);

  return (
    <Pagina>
      <NavegacionAlpha seccion={seccion} onSeccion={cambiar} onPreguntar={abrirChat} />
      <div className="pa-shell-cuerpo">
        <h2 className="pa-titulo-seccion">{t(`pnl_agente_nav_${seccion}`)}</h2>
        {seccion === "ahora" && <VistaHoy />}
        {seccion === "diario" && <VistaDiario key={subInicial} subInicial={subInicial} />}
        {seccion === "tesis" && <VistaTesis />}
        {seccion === "mente" && <VistaAgente />}
        {seccion === "sistema" && <VistaControl />}
      </div>
      {chatAbierto && <Chat alCerrar={cerrarChat} />}
    </Pagina>
  );
}
