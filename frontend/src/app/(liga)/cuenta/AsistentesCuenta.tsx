"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OAuthGrant, SupabaseClient } from "@supabase/supabase-js";
import { fecha, type Locale } from "@vennett/liga-dominio";
import { useLocale, useTranslations } from "next-intl";
import { useConfirmar } from "@/components/Confirmar";
import { borrarPermisoMcp, getPermisosMcp, guardarPermisoMcp } from "@/lib/liga/api";
import { useSupabase } from "@/lib/liga/supabase";
import { Interruptor } from "./Interruptor";
import { BarraCuenta, CuerpoCuenta, Grupo, useNavCuenta } from "./marco";
import { asistentesMcpHabilitado } from "./asistentes/habilitado";

const URL_MCP = "https://vennett.app/api/mcp/me";

type EstadoLista =
  | { tipo: "cargando" }
  | { tipo: "listo"; grants: OAuthGrant[]; permisos: Record<string, boolean> }
  | { tipo: "error" };

async function borrarPermisoBestEffort(clientId: string): Promise<void> {
  // Best effort: retry once and ignore failure so disconnect is never blocked.
  for (let intento = 0; intento < 2; intento++) {
    try {
      const res = await borrarPermisoMcp(clientId);
      if (res === true) return;
    } catch {
      // Ignored intentionally on best-effort cleanup.
    }
  }
}

function nombreAsistente(grant: OAuthGrant, respaldo: string): string {
  const limpio = grant.client?.name?.trim();
  return limpio || respaldo;
}

function fechaConectado(iso: string | undefined, idioma: Locale): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return fecha(d, undefined, idioma);
}

function EsqueletoAsistentes({ etiqueta }: { etiqueta: string }) {
  return (
    <div aria-busy="true" aria-label={etiqueta}>
      <Grupo>
        {[58, 44].map((ancho) => (
          <li key={ancho}>
            <div className="cu-celda alta">
              <span className="t">
                <span className="cu-esq" style={{ width: `${ancho}%`, height: 16 }} />
                <span className="cu-esq" style={{ width: "36%", marginTop: 8 }} />
              </span>
            </div>
          </li>
        ))}
      </Grupo>
    </div>
  );
}

function VacioAsistentes() {
  const t = useTranslations();
  return (
    <div className="cu-bloque">
      <h2 className="cu-h2">{t("app_cuenta_asistentes_vacio_titulo")}</h2>
      <p className="cu-frase">{t("app_cuenta_asistentes_vacio_texto")}</p>
      <p className="cu-secreto-app cu-url-mcp">{URL_MCP}</p>
    </div>
  );
}

function FilaAsistente({
  grant,
  idioma,
  borradores,
  guardandoPermiso,
  revocando,
  desactivado,
  onCambiarBorradores,
  onDesconectar,
}: {
  grant: OAuthGrant;
  idioma: Locale;
  borradores: boolean;
  guardandoPermiso: boolean;
  revocando: boolean;
  desactivado: boolean;
  onCambiarBorradores: (activo: boolean) => void;
  onDesconectar: () => void;
}) {
  const t = useTranslations();
  const nombre = nombreAsistente(grant, t("app_cuenta_asistentes_sin_nombre"));
  const cuando = fechaConectado(grant.granted_at, idioma);
  return (
    <li className="cu-fila-int cu-asistente">
      <div className="cu-asistente-cab">
        <div className="cu-fila-int-texto">
          <b>{nombre}</b>
          {cuando && <span>{t("app_cuenta_asistentes_conectado", { fecha: cuando })}</span>}
        </div>
        <button
          type="button"
          className="cu-enlace-app peligro"
          aria-label={t("app_cuenta_asistentes_desconectar_aria", { nombre })}
          disabled={desactivado}
          onClick={onDesconectar}
        >
          {revocando ? t("app_cuenta_asistentes_desconectando") : t("app_cuenta_asistentes_desconectar")}
        </button>
      </div>
      <div className="cu-asistente-permiso">
        <span>{t("app_cuenta_asistentes_borradores")}</span>
        <Interruptor
          activo={borradores}
          etiqueta={t("app_cuenta_asistentes_borradores_aria", { nombre })}
          desactivado={desactivado || guardandoPermiso}
          onCambio={onCambiarBorradores}
        />
      </div>
    </li>
  );
}

function AsistentesCuentaContenido() {
  const t = useTranslations();
  const locale = useLocale();
  const idioma: Locale = locale === "en" ? "en" : "es";
  const sb = useSupabase();
  const { avisar } = useNavCuenta();
  const { confirmar, dialogo } = useConfirmar();
  const [estado, setEstado] = useState<EstadoLista>({ tipo: "cargando" });
  const [revocandoId, setRevocandoId] = useState<string | null>(null);
  const [errorRevocar, setErrorRevocar] = useState<{ clientId: string; nombre: string } | null>(null);
  const [guardandoPermisos, setGuardandoPermisos] = useState<Record<string, boolean>>({});
  const [errorPermiso, setErrorPermiso] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  // Evita dobles clics sincronicos antes de que React desactive el boton.
  const revocandoRef = useRef(false);
  const guardandoRef = useRef<Set<string>>(new Set());

  const cargar = useCallback(async (cliente: SupabaseClient): Promise<EstadoLista> => {
    try {
      const [grantsRes, permisosRes] = await Promise.all([
        cliente.auth.oauth.listGrants(),
        getPermisosMcp().catch(() => null),
      ]);
      if (grantsRes.error || !Array.isArray(grantsRes.data)) return { tipo: "error" };
      const permisos: Record<string, boolean> = {};
      if (Array.isArray(permisosRes)) {
        for (const item of permisosRes) permisos[item.client_id] = Boolean(item.borradores);
      }
      return { tipo: "listo", grants: grantsRes.data, permisos };
    } catch {
      return { tipo: "error" };
    }
  }, []);

  useEffect(() => {
    if (!sb) return;
    let vivo = true;
    void (async () => {
      const resultado = await cargar(sb);
      if (vivo) setEstado(resultado);
    })();
    return () => {
      vivo = false;
    };
  }, [sb, intento, cargar]);

  const reintentarCarga = () => {
    setEstado({ tipo: "cargando" });
    setErrorRevocar(null);
    setErrorPermiso(null);
    setIntento((n) => n + 1);
  };

  const actualizarPermisoLocal = (clientId: string, borradores: boolean) => {
    setEstado((prev) =>
      prev.tipo === "listo"
        ? { ...prev, permisos: { ...prev.permisos, [clientId]: borradores } }
        : prev,
    );
  };

  const cambiarBorradores = async (grant: OAuthGrant, activo: boolean) => {
    const clientId = grant.client.id;
    if (revocandoRef.current || guardandoRef.current.has(clientId) || estado.tipo !== "listo") return;
    const nombre = nombreAsistente(grant, t("app_cuenta_asistentes_sin_nombre"));
    const anterior = Boolean(estado.permisos[clientId]);
    guardandoRef.current.add(clientId);
    setGuardandoPermisos((prev) => ({ ...prev, [clientId]: true }));
    setErrorPermiso(null);
    actualizarPermisoLocal(clientId, activo);
    try {
      const res = await guardarPermisoMcp(clientId, activo);
      if (typeof res === "string") {
        actualizarPermisoLocal(clientId, anterior);
        setErrorPermiso(t("app_cuenta_asistentes_error_borradores", { nombre }));
      } else {
        actualizarPermisoLocal(clientId, res.borradores);
      }
    } catch {
      actualizarPermisoLocal(clientId, anterior);
      setErrorPermiso(t("app_cuenta_asistentes_error_borradores", { nombre }));
    } finally {
      guardandoRef.current.delete(clientId);
      setGuardandoPermisos((prev) => {
        const next = { ...prev };
        delete next[clientId];
        return next;
      });
    }
  };

  const ejecutarRevocacion = async (clientId: string, nombre: string) => {
    if (!sb || revocandoRef.current) return;
    revocandoRef.current = true;
    setRevocandoId(clientId);
    setErrorRevocar(null);
    setErrorPermiso(null);
    try {
      const { error } = await sb.auth.oauth.revokeGrant({ clientId });
      if (error) {
        setErrorRevocar({ clientId, nombre });
        return;
      }
      await borrarPermisoBestEffort(clientId);
      avisar(t("app_cuenta_asistentes_desconectado", { nombre }));
      const actualizado = await cargar(sb);
      setEstado(actualizado);
    } catch {
      setErrorRevocar({ clientId, nombre });
    } finally {
      revocandoRef.current = false;
      setRevocandoId(null);
    }
  };

  const pedirDesconectar = async (grant: OAuthGrant) => {
    if (!sb || revocandoRef.current) return;
    revocandoRef.current = true;
    const nombre = nombreAsistente(grant, t("app_cuenta_asistentes_sin_nombre"));
    let confirmado = false;
    try {
      confirmado = await confirmar({
        titulo: t("app_cuenta_asistentes_confirmar_titulo", { nombre }),
        texto: t("app_cuenta_asistentes_confirmar_texto"),
        aceptar: t("app_cuenta_asistentes_desconectar"),
        peligro: true,
      });
    } finally {
      revocandoRef.current = false;
    }
    if (!confirmado) return;
    await ejecutarRevocacion(grant.client.id, nombre);
  };

  let cuerpo;
  if (sb === null) {
    cuerpo = <p className="cu-mini">{t("auth_cuentas_cerradas")}</p>;
  } else if (sb === undefined || estado.tipo === "cargando") {
    cuerpo = <EsqueletoAsistentes etiqueta={t("account_cargando_aria")} />;
  } else if (estado.tipo === "error") {
    cuerpo = (
      <div className="cu-bloque">
        <p className="cu-error" role="alert">
          {t("app_cuenta_asistentes_error_cargar")}
        </p>
        <button type="button" className="cu-btn-app sec" onClick={reintentarCarga}>
          {t("account_reintentar")}
        </button>
      </div>
    );
  } else if (estado.grants.length === 0) {
    cuerpo = <VacioAsistentes />;
  } else {
    cuerpo = (
      <div className="cu-secciones">
        <ul className="cu-lista-plana">
          {estado.grants.map((grant) => (
            <FilaAsistente
              key={grant.client.id}
              grant={grant}
              idioma={idioma}
              borradores={Boolean(estado.permisos[grant.client.id])}
              guardandoPermiso={Boolean(guardandoPermisos[grant.client.id])}
              revocando={revocandoId === grant.client.id}
              desactivado={revocandoId !== null}
              onCambiarBorradores={(activo) => void cambiarBorradores(grant, activo)}
              onDesconectar={() => void pedirDesconectar(grant)}
            />
          ))}
        </ul>
        {errorPermiso && (
          <p className="cu-error" role="alert">
            {errorPermiso}
          </p>
        )}
        {errorRevocar && (
          <div className="cu-bloque">
            <p className="cu-error" role="alert">
              {t("app_cuenta_asistentes_error_desconectar", { nombre: errorRevocar.nombre })}
            </p>
            <button
              type="button"
              className="cu-btn-app sec"
              disabled={revocandoId !== null}
              onClick={() => void ejecutarRevocacion(errorRevocar.clientId, errorRevocar.nombre)}
            >
              {t("account_reintentar")}
            </button>
          </div>
        )}
        <p className="cu-mini">{t("app_cuenta_asistentes_nota")}</p>
      </div>
    );
  }

  return (
    <>
      <BarraCuenta titulo={t("app_cuenta_asistentes_titulo")} />
      <CuerpoCuenta llega={estado.tipo === "listo"}>{cuerpo}</CuerpoCuenta>
      {dialogo}
    </>
  );
}

export function AsistentesCuenta() {
  if (!asistentesMcpHabilitado()) return null;
  return <AsistentesCuentaContenido />;
}
