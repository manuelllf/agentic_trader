"use client";

import Link from "@/components/Enlace";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { normalizeLocale } from "@/i18n/locale";
import { crearLiga, unirseLiga, type LigaDetalle, type LigaResumen } from "@/lib/liga/api";
import { invalidar } from "@/lib/liga/cache";
import { Hoja } from "../_ui/Hoja";

// Letras y cifras que admite el código: sin I, O, 0 ni 1, como en el servidor.
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LONGITUD_CODIGO = 8;

function codigoLimpio(valor: string): string {
  return valor.toUpperCase().split("").filter((c) => ALFABETO.includes(c)).join("").slice(0, LONGITUD_CODIGO);
}

export function HojaUnirse({ abierta, onCerrar, onUnida }: {
  abierta: boolean; onCerrar: () => void; onUnida: (id: string) => void;
}) {
  const t = useTranslations();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const turno = useRef(0);

  useEffect(() => {
    if (!abierta) return;
    const id = window.setTimeout(() => campo.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [abierta]);

  useEffect(() => {
    if (!abierta) turno.current += 1;
  }, [abierta]);

  useEffect(() => () => { turno.current += 1; }, []);

  const cerrar = () => { turno.current += 1; setCodigo(""); setError(null); setOcupada(false); onCerrar(); };
  const enviar = async () => {
    const mio = turno.current;
    setOcupada(true);
    setError(null);
    const r = await unirseLiga(codigo);
    if (typeof r === "string") {
      if (mio === turno.current) { setOcupada(false); setError(r); }
      return;
    }
    invalidar("mis-ligas");
    if (mio !== turno.current) return;
    setOcupada(false);
    setCodigo("");
    onUnida(r.id);
  };

  return (
    <Hoja abierta={abierta} titulo={t("private_leagues_join_title")} cancelar={t("common_cancelar")}
      accion={t("private_leagues_join_short")} accionDesactivada={ocupada || codigo.length !== LONGITUD_CODIGO}
      onAccion={enviar} onCerrar={cerrar}>
      <div className="pv-hoja-pad">
        <input ref={campo} className={`pv-campo codigo${error ? " error" : ""}`} value={codigo} maxLength={LONGITUD_CODIGO}
          inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          placeholder={t("private_leagues_invite_code")} aria-label={t("private_leagues_invite_code")}
          aria-invalid={error ? true : undefined}
          onChange={(e) => { setCodigo(codigoLimpio(e.target.value)); setError(null); }} />
        {error && <p className="pv-error" role="alert">{error}</p>}
        <p className="pv-nota">{t("private_leagues_join_note")}</p>
      </div>
    </Hoja>
  );
}

export function HojaCrear({ abierta, onCerrar, onCreada }: {
  abierta: boolean; onCerrar: () => void; onCreada: (id: string) => void;
}) {
  const t = useTranslations();
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const turno = useRef(0);

  useEffect(() => {
    if (!abierta) return;
    const id = window.setTimeout(() => campo.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [abierta]);

  useEffect(() => {
    if (!abierta) turno.current += 1;
  }, [abierta]);

  useEffect(() => () => { turno.current += 1; }, []);

  const cerrar = () => { turno.current += 1; setNombre(""); setError(null); setOcupada(false); onCerrar(); };
  const enviar = async () => {
    const limpio = nombre.trim();
    if (!limpio) return;
    const mio = turno.current;
    setOcupada(true);
    setError(null);
    const r = await crearLiga(limpio);
    if (typeof r === "string") {
      if (mio === turno.current) { setOcupada(false); setError(r); }
      return;
    }
    invalidar("mis-ligas");
    if (mio !== turno.current) return;
    setOcupada(false);
    setNombre("");
    onCreada(r.id);
  };

  return (
    <Hoja abierta={abierta} titulo={t("private_leagues_create_button")} cancelar={t("common_cancelar")}
      accion={t("private_leagues_create_short")} accionDesactivada={ocupada || !nombre.trim()}
      onAccion={enviar} onCerrar={cerrar}>
      <div className="pv-hoja-pad">
        <p className="pv-nota">{t("private_leagues_create_note")}</p>
        <input ref={campo} className={`pv-campo${error ? " error" : ""}`} value={nombre} maxLength={40} autoComplete="off"
          placeholder={t("private_leagues_name_placeholder")} aria-label={t("private_leagues_name")}
          aria-invalid={error ? true : undefined}
          onChange={(e) => setNombre(e.target.value)} />
        {error && <p className="pv-error" role="alert">{error}</p>}
      </div>
    </Hoja>
  );
}

export function HojaMetodo({ abierta, onCerrar, consultado }: {
  abierta: boolean; onCerrar: () => void; consultado: string | null;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  return (
    <Hoja abierta={abierta} titulo={t("app_liga_privadas_compara_t")} accion={t("private_leagues_done")} onCerrar={onCerrar}>
      <div className="pv-hoja-pad pv-texto">
        <p>{t("app_liga_privadas_compara_p1")}</p>
        <p>{t("app_liga_privadas_compara_p2")}</p>
        <p>{t("app_liga_privadas_compara_p3")}</p>
        {consultado && <p className="pv-texto-mercado">{t("private_leagues_market_checked", {
          time: new Date(consultado).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }),
        })}</p>}
        <p className="pv-texto-enlace"><Link className="pv-enlace" href="/como-funciona" replace>{t("private_leagues_view_rules")}</Link></p>
      </div>
    </Hoja>
  );
}

/** Invitar (solo quien organiza): el código, copiarlo y cambiarlo. */
export function HojaInvitar({ abierta, onCerrar, liga, copiado, aviso, onCopiar, onRotar }: {
  abierta: boolean;
  onCerrar: () => void;
  liga: LigaDetalle;
  copiado: boolean;
  aviso: string | null;
  onCopiar: () => void;
  onRotar: () => void;
}) {
  const t = useTranslations();
  return (
    <Hoja abierta={abierta} titulo={t("private_leagues_invite_button")} accion={t("private_leagues_done")} onCerrar={onCerrar}>
      <div className="pv-hoja-pad">
        {liga.codigo && <p className="pv-codigo-gr" aria-label={t("private_leagues_invite_code")}>{liga.codigo}</p>}
        <button type="button" className="pv-boton" onClick={onCopiar}>
          {copiado ? t("private_leagues_code_copied") : t("private_leagues_copy_code")}
        </button>
        <p className="pv-nota centrada">{t("private_leagues_share_code_note")}</p>
        {aviso && <p className="pv-error" role="alert">{aviso}</p>}
        <button type="button" className="pv-enlace pv-invitar-cambiar" onClick={onRotar}>{t("private_leagues_change_code")}</button>
      </div>
    </Hoja>
  );
}

/** Miembros: solo el nombre y, para quien organiza, expulsar a los demás. */
export function HojaMiembros({ abierta, onCerrar, liga, aviso, onExpulsar }: {
  abierta: boolean;
  onCerrar: () => void;
  liga: LigaDetalle;
  aviso: string | null;
  onExpulsar: (alias: string) => void;
}) {
  const t = useTranslations();
  return (
    <Hoja abierta={abierta} titulo={t("private_leagues_members_button")} accion={t("private_leagues_done")} onCerrar={onCerrar}>
      <div className="pv-hoja-pad">
        <div className="pv-grupo">
          {liga.miembros.map((m) => (
            <div className="pv-celda pv-miembro" key={m.alias}>
              <span className="lv-nombre">
                <b>{m.alias}</b>
              </span>
              {liga.es_dueno && !m.es_yo && (
                <button type="button" className="pv-quitar" onClick={() => onExpulsar(m.alias)}>{t("private_leagues_remove")}</button>
              )}
            </div>
          ))}
        </div>
        {aviso && <p className="pv-error" role="alert">{aviso}</p>}
      </div>
    </Hoja>
  );
}

/** Selector de liga al tocar el título en móvil y tablet: lista de ligas más unirse y crear. */
export function HojaElegirLiga({
  abierta,
  onCerrar,
  ligas,
  activaId,
  puedeCrear,
  onElegir,
  onUnirse,
  onCrear,
}: {
  abierta: boolean;
  onCerrar: () => void;
  ligas: LigaResumen[];
  activaId: string | null;
  puedeCrear: boolean;
  onElegir: (id: string) => void;
  onUnirse: () => void;
  onCrear: () => void;
}) {
  const t = useTranslations();
  return (
    <Hoja abierta={abierta} titulo={t("private_leagues_switch_league")} accion={t("private_leagues_done")} onCerrar={onCerrar}>
      <div className="pv-hoja-pad">
        {ligas.length > 0 && (
          <div className="pv-grupo-lista pv-hoja-ligas">
            {ligas.map((l) => {
              const activa = l.id === activaId;
              return (
                <button
                  key={l.id}
                  type="button"
                  className={`pv-fila${activa ? " activa" : ""}`}
                  aria-current={activa ? "true" : undefined}
                  onClick={() => { onElegir(l.id); onCerrar(); }}
                >
                  <span className="pv-inicial" aria-hidden="true">
                    {l.nombre.trim().charAt(0).toLocaleUpperCase()}
                  </span>
                  <span className="pv-fila-t">
                    <b>{l.nombre}</b>
                    <small>
                      {l.n_miembros === 1
                        ? t("private_leagues_only_you")
                        : t("private_leagues_people", { count: l.n_miembros })}
                    </small>
                  </span>
                  <span className="pv-fila-p num">
                    {l.puesto ? t("private_leagues_place", { place: l.puesto }) : ""}
                  </span>
                  <span className="pv-check" aria-hidden="true">
                    {activa && (
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2"
                        strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 8.5 6.5 12 13 4.5" />
                      </svg>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="pv-bloque-acciones">
          {puedeCrear && (
            <button type="button" className="pv-boton" onClick={() => { onCerrar(); onCrear(); }}>
              {t("private_leagues_create_button")}
            </button>
          )}
          <button
            type="button"
            className={`pv-boton tinte${puedeCrear ? "" : " solo"}`}
            onClick={() => { onCerrar(); onUnirse(); }}
          >
            {t("private_leagues_join_button")}
          </button>
        </div>
      </div>
    </Hoja>
  );
}
