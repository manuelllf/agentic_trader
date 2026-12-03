"use client";

// Sin foto de perfil, la cuenta vive detrás de los tres puntos. Sin sesión no hay menú: con una sola
// opción, «Entrar» va como botón directo (DESIGN §7).

import { PLANES_VISIBLES } from "@/lib/liga/planes";
import Link from "@/components/Enlace";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useSesion } from "./SesionContext";
import { Chip } from "../_ui/Chip";
import { cuentaEnHoja, useHojaCuenta } from "../cuenta/hojaContexto";

const iconos = {
  u: <><circle cx="12" cy="8" r="3.6" /><path d="M5 20c.6-3.6 3.5-5.6 7-5.6s6.4 2 7 5.6" /></>,
  p: <><path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.6 7.5 9.5 4.4-1.9 7.5-5.1 7.5-9.5V6Z" /><path d="m9 12 2.2 2.2L15.5 10" /></>,
  s: <><path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" /><path d="M15 8l4 4-4 4M19 12H9" /></>,
  l: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></>,
};

function Icono({ tipo }: { tipo: keyof typeof iconos }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconos[tipo]}</svg>;
}

export function Sesion() {
  const t = useTranslations();
  const { estado, yo, cerrarSesion } = useSesion();
  const hojaCuenta = useHojaCuenta();
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", escape);
    };
  }, [abierto]);

  const salir = async () => {
    setAbierto(false);
    await cerrarSesion();
  };
  // El botón está desde el primer pintado (maqueta v12); hasta que llega la sesión no se abre.
  const cargando = estado === "cargando";
  const panel = yo?.aal2 ? "/admin" : "/cuenta/verificacion?next=/admin";
  const cerrar = () => setAbierto(false);

  // «Entrar» va a la derecha, donde con sesión está la campana. El hueco de la izquierda mantiene el logo
  // en su sitio al entrar.
  if (estado === "fuera") return <>
    <span className="cuenta-hueco" aria-hidden="true" />
    <Link href="/entrar" className="entrar-cabecera">{t("account_entrar")}</Link>
  </>;

  return (
    <div className="cuenta" ref={caja}>
      <button type="button" className="puntos" aria-haspopup="menu" aria-expanded={abierto}
        aria-label={t("account_menu_aria")} disabled={cargando} onClick={() => setAbierto((a) => !a)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      {abierto && (
        <div className="cuenta-menu" role="menu">
          <div className="quien">{t("account_sesion_de", { alias: yo?.alias ?? t("account_tu_cuenta") })}</div>
          {PLANES_VISIBLES && (yo?.plan === "pro" || yo?.pase_liga) && (
            <div className="insignias">
              {yo?.plan === "pro" && <Chip>{t("account_badge_pro")}</Chip>}
              {yo?.pase_liga && <Chip>{t("account_badge_pase")}</Chip>}
            </div>
          )}
          <Link href="/cuenta" role="menuitem" className="cuenta-item" onClick={(e: MouseEvent<HTMLAnchorElement>) => {
            cerrar();
            if (hojaCuenta && cuentaEnHoja()) { e.preventDefault(); hojaCuenta.abrir(); }
          }}><Icono tipo="u" />{t("account_tu_cuenta")}</Link>
          {PLANES_VISIBLES && (<Link href="/cuenta/plan" role="menuitem" className="cuenta-item" onClick={cerrar}><Icono tipo="l" />{t("planes_titulo")}</Link>)}
          {yo?.admin && <Link href={panel} role="menuitem" className="cuenta-item" onClick={cerrar}><Icono tipo="p" />{t("account_panel_control")}</Link>}
          <hr />
          <button type="button" role="menuitem" className="cuenta-item salir" onClick={salir}><Icono tipo="s" />{t("account_salir")}</button>
        </div>
      )}
    </div>
  );
}
