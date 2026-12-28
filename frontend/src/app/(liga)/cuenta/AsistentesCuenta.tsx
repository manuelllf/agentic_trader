"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OAuthGrant, SupabaseClient } from "@supabase/supabase-js";
import { fecha, type Locale } from "@vennett/liga-dominio";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import {
  borrarPermisoMcp, confirmarPermisoMcp, getGrantsOAuth, getPermisosMcp, getYo, guardarPermisoMcp,
} from "@/lib/liga/api";
import { invalidar } from "@/lib/liga/cache";
import { useSupabase } from "@/lib/liga/supabase";
import { Interruptor } from "./Interruptor";
import { BarraCuenta, CabGrupo, Chevron, CuerpoCuenta, Grupo, useNavCuenta } from "./marco";
import { asistentesMcpHabilitado } from "./asistentes/habilitado";
import {
  EVENTO_CAMBIO_ASISTENTES,
  MarcaProveedor,
  ORDEN_PROVEEDORES,
  PROVEEDORES,
  URL_MCP,
  proveedorPorNombre,
  type ProveedorId,
} from "./asistentes/proveedores";

type EstadoLista =
  | { tipo: "cargando" }
  | { tipo: "listo"; grants: OAuthGrant[]; permisos: Record<string, boolean>;
      confirmados: Record<string, boolean>; aal2: boolean }
  | { tipo: "error" };

type VistaAsistentes =
  | { tipo: "lista" }
  | { tipo: "guia"; proveedor: ProveedorId }
  | { tipo: "detalle"; clientId: string };

async function borrarPermisoBestEffort(clientId: string): Promise<void> {
  // Reintenta una vez y no bloquea la desconexión si falla la limpieza del permiso.
  for (let intento = 0; intento < 2; intento++) {
    try {
      const res = await borrarPermisoMcp(clientId);
      if (res === true) return;
    } catch {
      // Ignorado intencionadamente en la limpieza de mejor esfuerzo.
    }
  }
}

async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Sin acceso al portapapeles en contextos restringidos.
  }
  return false;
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

function BotonCopiar({
  valor,
  etiquetaCopiar,
  etiquetaCopiado,
  copiado,
  onCopiar,
}: {
  valor: string;
  etiquetaCopiar: string;
  etiquetaCopiado: string;
  copiado: boolean;
  onCopiar: () => void;
}) {
  return (
    <button type="button" className="cu-asist-dir" onClick={onCopiar}>
      <code>{valor}</code>
      <span>{copiado ? `${etiquetaCopiado} ✓` : etiquetaCopiar}</span>
    </button>
  );
}

function AsistentesCuentaContenido() {
  const t = useTranslations();
  const locale = useLocale();
  const idioma: Locale = locale === "en" ? "en" : "es";
  const sb = useSupabase();
  const { avisar } = useNavCuenta();
  const [confirmandoCodigo, setConfirmandoCodigo] = useState<Record<string, boolean>>({});
  const [estado, setEstado] = useState<EstadoLista>({ tipo: "cargando" });
  const [vista, setVista] = useState<VistaAsistentes>({ tipo: "lista" });
  const [copiadoUrl, setCopiadoUrl] = useState(false);
  const [copiadoCliente, setCopiadoCliente] = useState(false);
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);
  const [revocandoId, setRevocandoId] = useState<string | null>(null);
  const [errorRevocar, setErrorRevocar] = useState<{ clientId: string; nombre: string } | null>(null);
  const [guardandoPermisos, setGuardandoPermisos] = useState<Record<string, boolean>>({});
  const [errorPermiso, setErrorPermiso] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  // Evita dobles clics sincrónicos antes de que React desactive el botón.
  const revocandoRef = useRef(false);
  const guardandoRef = useRef<Set<string>>(new Set());

  const cargar = useCallback(async (cliente: SupabaseClient): Promise<EstadoLista> => {
    try {
      const [grants, permisosRes, yoRes] = await Promise.all([
        getGrantsOAuth(cliente),
        getPermisosMcp().catch(() => null),
        getYo().catch(() => null),
      ]);
      const permisos: Record<string, boolean> = {};
      const confirmados: Record<string, boolean> = {};
      if (Array.isArray(permisosRes)) {
        for (const item of permisosRes) {
          permisos[item.client_id] = Boolean(item.borradores);
          confirmados[item.client_id] = Boolean(item.confirmado_aal2_en);
        }
      }
      return {
        tipo: "listo", grants, permisos, confirmados,
        aal2: typeof yoRes === "object" && yoRes !== null && Boolean(yoRes.aal2),
      };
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

  const irALista = () => {
    setVista({ tipo: "lista" });
    setConfirmandoId(null);
    setCopiadoUrl(false);
    setCopiadoCliente(false);
    setErrorPermiso(null);
    setErrorRevocar(null);
  };

  const abrirGuia = (proveedor: ProveedorId) => {
    setVista({ tipo: "guia", proveedor });
    setCopiadoUrl(false);
    setCopiadoCliente(false);
  };

  const abrirDetalle = (clientId: string) => {
    setVista({ tipo: "detalle", clientId });
    setConfirmandoId(null);
    setErrorPermiso(null);
    setErrorRevocar(null);
  };

  const reintentarCarga = () => {
    setEstado({ tipo: "cargando" });
    setErrorRevocar(null);
    setErrorPermiso(null);
    setIntento((n) => n + 1);
  };

  const copiarDireccion = async () => {
    await copiarTexto(URL_MCP);
    setCopiadoUrl(true);
  };

  const copiarIdCliente = async (clientId: string) => {
    await copiarTexto(clientId);
    setCopiadoCliente(true);
  };

  const copiarYAbrir = async (url: string) => {
    await copiarTexto(URL_MCP);
    setCopiadoUrl(true);
    window.open(url, "_blank", "noopener,noreferrer");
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

  const confirmarAsistente = async (grant: OAuthGrant) => {
    const clientId = grant.client.id;
    if (estado.tipo !== "listo" || confirmandoCodigo[clientId]) return;
    const nombre = nombreAsistente(grant, t("app_cuenta_asistentes_sin_nombre"));
    setConfirmandoCodigo((prev) => ({ ...prev, [clientId]: true }));
    setErrorPermiso(null);
    try {
      const res = await confirmarPermisoMcp(clientId);
      if (typeof res === "string" || !res.confirmado_aal2_en) {
        setErrorPermiso(t("app_cuenta_asistentes_error_confirmar", { nombre }));
      } else {
        setEstado((prev) =>
          prev.tipo === "listo"
            ? { ...prev, confirmados: { ...prev.confirmados, [clientId]: true } }
            : prev,
        );
      }
    } catch {
      setErrorPermiso(t("app_cuenta_asistentes_error_confirmar", { nombre }));
    } finally {
      setConfirmandoCodigo((prev) => {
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
      // Revocar cambia los grants: la lectura compartida debe pedirlos de nuevo.
      invalidar("oauth-grants", "mcp-permisos");
      avisar(t("app_cuenta_asistentes_desconectado", { nombre }));
      window.dispatchEvent(new Event(EVENTO_CAMBIO_ASISTENTES));
      const actualizado = await cargar(sb);
      setEstado(actualizado);
      setConfirmandoId(null);
      setVista({ tipo: "lista" });
    } catch {
      setErrorRevocar({ clientId, nombre });
    } finally {
      revocandoRef.current = false;
      setRevocandoId(null);
    }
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
  } else if (vista.tipo === "guia") {
    const prov = PROVEEDORES[vista.proveedor];
    cuerpo = (
      <div className="cu-asist-vista">
        <button type="button" className="cu-asist-volver" onClick={irALista}>
          {`‹ ${t("app_cuenta_asistentes_volver")}`}
        </button>
        <div className="cu-asist-quien">
          <MarcaProveedor proveedor={prov.id} tam="xl" />
          <div>
            <h2 className="cu-h2">{prov.nombre}</h2>
            <p className="cu-mini">{t(prov.dispKey)}</p>
          </div>
        </div>
        <ol className="cu-asist-pasos">
          {prov.pasosKeys.map((pasoKey, idx) => (
            <li key={pasoKey} className="cu-asist-paso">
              <span className="cu-asist-num" aria-hidden="true">
                {idx + 1}
              </span>
              <span>{t(pasoKey)}</span>
            </li>
          ))}
        </ol>
        <BotonCopiar
          valor={URL_MCP}
          etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
          etiquetaCopiado={t("app_cuenta_asistentes_copiada")}
          copiado={copiadoUrl}
          onCopiar={() => void copiarDireccion()}
        />
        {prov.clientId && (
          <div className="cu-asist-cliente">
            <p className="cu-cab">{t("app_cuenta_asistentes_id_cliente")}</p>
            <BotonCopiar
              valor={prov.clientId}
              etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
              etiquetaCopiado={t("app_cuenta_asistentes_copiado")}
              copiado={copiadoCliente}
              onCopiar={() => void copiarIdCliente(prov.clientId!)}
            />
          </div>
        )}
        <button
          type="button"
          className="cu-btn-app cu-asist-abrir"
          onClick={() => void copiarYAbrir(prov.url)}
        >
          {t("app_cuenta_asistentes_copiar_y_abrir", { web: prov.web })}
        </button>
        <p className="cu-mini">{t(prov.notaKey)}</p>
      </div>
    );
  } else {
    const grantActivo =
      vista.tipo === "detalle" ? estado.grants.find((g) => g.client.id === vista.clientId) : undefined;

    if (grantActivo) {
      const clientId = grantActivo.client.id;
      const proveedor = proveedorPorNombre(grantActivo.client?.name);
      const nombre = nombreAsistente(grantActivo, t("app_cuenta_asistentes_sin_nombre"));
      const cuando = fechaConectado(grantActivo.granted_at, idioma);
      const borradores = Boolean(estado.permisos[clientId]);
      const revocando = revocandoId === clientId;
      const confirmando = confirmandoId === clientId;

      cuerpo = (
        <div className="cu-asist-vista">
          <button type="button" className="cu-asist-volver" onClick={irALista}>
            {`‹ ${t("app_cuenta_asistentes_volver")}`}
          </button>
          <div className="cu-asist-quien">
            <MarcaProveedor proveedor={proveedor} tam="xl" />
            <div>
              <h2 className="cu-h2">{nombre}</h2>
              {cuando && <p className="cu-mini">{t("app_cuenta_asistentes_conectado", { fecha: cuando })}</p>}
            </div>
          </div>

          <CabGrupo>{t("app_cuenta_asistentes_puede_leer")}</CabGrupo>
          <Grupo>
            <li className="cu-asist-perm">
              <span className="cu-asist-check" aria-hidden="true">
                ✓
              </span>
              <span className="t">{t("app_cuenta_asistentes_leer_estrategias")}</span>
            </li>
            <li className="cu-asist-perm">
              <span className="cu-asist-check" aria-hidden="true">
                ✓
              </span>
              <span className="t">{t("app_cuenta_asistentes_leer_resultados")}</span>
            </li>
          </Grupo>

          <CabGrupo>{t("app_cuenta_asistentes_puede_escribir")}</CabGrupo>
          <Grupo>
            <li className="cu-asist-perm">
              <span className="t">
                <span>{t("app_cuenta_asistentes_borradores_titulo")}</span>
                <small>{t("app_cuenta_asistentes_borradores_desc")}</small>
              </span>
              <Interruptor
                activo={borradores}
                etiqueta={t("app_cuenta_asistentes_borradores_aria", { nombre })}
                desactivado={revocandoId !== null || Boolean(guardandoPermisos[clientId])}
                onCambio={(activo) => void cambiarBorradores(grantActivo, activo)}
              />
            </li>
          </Grupo>
          {estado.aal2 && !estado.confirmados[clientId] && (
            <Grupo>
              <li className="cu-asist-perm">
                <span className="t">
                  <span>{t("app_cuenta_asistentes_confirmar_codigo")}</span>
                  <small>{t("app_cuenta_asistentes_confirmar_codigo_desc")}</small>
                </span>
                <button
                  type="button"
                  className="cu-btn-app"
                  disabled={Boolean(confirmandoCodigo[clientId]) || revocandoId !== null}
                  onClick={() => void confirmarAsistente(grantActivo)}
                >
                  {t("app_cuenta_asistentes_confirmar_codigo")}
                </button>
              </li>
            </Grupo>
          )}
          {errorPermiso && (
            <p className="cu-error" role="alert">
              {errorPermiso}
            </p>
          )}

          <CabGrupo>{t("app_cuenta_asistentes_no_envia_titulo")}</CabGrupo>
          <Grupo>
            <li className="cu-asist-perm">
              <span className="cu-asist-no" aria-hidden="true">
                ✕
              </span>
              <span className="t">{t("app_cuenta_asistentes_no_envia_datos")}</span>
            </li>
          </Grupo>

          <div className="cu-grupo cu-asist-desconectar-bloque">
            {confirmando ? (
              <div className="cu-asist-conf">
                <p>{t("app_cuenta_asistentes_confirmar_texto")}</p>
                <button
                  type="button"
                  className="cu-btn-app peligro"
                  disabled={revocandoId !== null}
                  onClick={() => void ejecutarRevocacion(clientId, nombre)}
                >
                  {revocando
                    ? t("app_cuenta_asistentes_desconectando")
                    : t("app_cuenta_asistentes_desconectar_nombre", { nombre })}
                </button>
                <button
                  type="button"
                  className="cu-asist-cancelar"
                  disabled={revocandoId !== null}
                  onClick={() => setConfirmandoId(null)}
                >
                  {t("common_cancelar")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="cu-asist-quita"
                aria-label={t("app_cuenta_asistentes_desconectar_aria", { nombre })}
                disabled={revocandoId !== null}
                onClick={() => {
                  setErrorRevocar(null);
                  setConfirmandoId(clientId);
                }}
              >
                {t("app_cuenta_asistentes_desconectar")}
              </button>
            )}
          </div>

          {errorRevocar && errorRevocar.clientId === clientId && (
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
        </div>
      );
    } else {
      const proveedoresConectados = new Set<ProveedorId>();
      for (const grant of estado.grants) {
        const prov = proveedorPorNombre(grant.client?.name);
        if (prov) proveedoresConectados.add(prov);
      }
      const libres = ORDEN_PROVEEDORES.filter((id) => !proveedoresConectados.has(id));

      cuerpo = (
        <div className="cu-asist-vista">
          {estado.grants.length > 0 && (
            <>
              <Grupo>
                {estado.grants.map((grant) => {
                  const prov = proveedorPorNombre(grant.client?.name);
                  const nombre = nombreAsistente(grant, t("app_cuenta_asistentes_sin_nombre"));
                  const cuando = fechaConectado(grant.granted_at, idioma);
                  return (
                    <li key={grant.client.id}>
                      <button
                        type="button"
                        className="cu-celda cu-asist-fila"
                        onClick={() => abrirDetalle(grant.client.id)}
                      >
                        <MarcaProveedor proveedor={prov} />
                        <span className="t">
                          <b>{nombre}</b>
                          {cuando && <small>{t("app_cuenta_asistentes_conectado", { fecha: cuando })}</small>}
                        </span>
                        <Chevron />
                      </button>
                    </li>
                  );
                })}
              </Grupo>
              {libres.length > 0 && <CabGrupo>{t("app_cuenta_asistentes_conectar_otro")}</CabGrupo>}
            </>
          )}

          {libres.length > 0 && (
            <Grupo>
              {libres.map((id) => {
                const prov = PROVEEDORES[id];
                return (
                  <li key={id}>
                    <button
                      type="button"
                      className="cu-celda cu-asist-fila"
                      onClick={() => abrirGuia(id)}
                    >
                      <MarcaProveedor proveedor={id} />
                      <span className="t">
                        <b>{prov.nombre}</b>
                        <small>{t(prov.dispKey)}</small>
                      </span>
                      <Chevron />
                    </button>
                  </li>
                );
              })}
            </Grupo>
          )}

          <p className="cu-mini">{t("app_cuenta_asistentes_pie_otros")}</p>
          <BotonCopiar
            valor={URL_MCP}
            etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
            etiquetaCopiado={t("app_cuenta_asistentes_copiada")}
            copiado={copiadoUrl}
            onCopiar={() => void copiarDireccion()}
          />
          {estado.grants.length === 0 && (
            <p className="cu-asist-mcp-enlace">
              <Link href="/mcp">{t("app_cuenta_asistentes_ver_que_puede_hacer")}</Link>
            </p>
          )}
        </div>
      );
    }
  }

  return (
    <>
      <BarraCuenta titulo={t("app_cuenta_asistentes_titulo")} />
      <CuerpoCuenta llega={estado.tipo === "listo"}>{cuerpo}</CuerpoCuenta>
    </>
  );
}

export function AsistentesCuenta() {
  if (!asistentesMcpHabilitado()) return null;
  return <AsistentesCuentaContenido />;
}
