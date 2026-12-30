"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { OAuthGrant, SupabaseClient } from "@supabase/supabase-js";
import { fecha, type Locale } from "@vennett/liga-dominio";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import {
  borrarPermisoMcp, confirmarPermisoMcp, getGrantsOAuth, getPermisosMcp, guardarPermisoMcp,
} from "@/lib/liga/api";
import { useSesion } from "../_sesion/SesionContext";
import { invalidar } from "@/lib/liga/cache";
import { buscarCapa, cerrarCapaPrefijo, empujarCapa, suscribirCapas } from "@/lib/liga/capas";
import { useSupabase } from "@/lib/liga/supabase";
import { Interruptor } from "./Interruptor";
import { BarraCuenta, Chevron, CuerpoCuenta, useNavCuenta } from "./marco";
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

/** Asistentes en espera: tarjeta vacía y proveedores de hueso; pie y enlace, reales. */
function EsqueletoAsistentes() {
  const t = useTranslations();
  return (
    <div className="cu-asist-vista cu-asist-lista" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{t("common_cargando")}</span>
      <section className="cu-card cu-asist-vacio">
        <span className="cu-esq" style={{ width: "58%", height: 20 }} />
        <span className="cu-esq" style={{ width: "88%", height: 13, marginTop: 12 }} />
        <span className="cu-esq" style={{ width: "94%", height: 13, marginTop: 8 }} />
        <span className="cu-esq" style={{ width: "52%", height: 13, marginTop: 8 }} />
        <span className="cu-asist-dir" aria-hidden="true">
          <span className="cu-esq" style={{ flex: 1, height: 18 }} />
          <span>{t("app_cuenta_asistentes_copiar")}</span>
        </span>
      </section>
      <ul className="cu-grupo cu-asist-proveedores" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <li key={i}>
            <span className="cu-celda cu-asist-fila">
              <span style={{ width: 34, height: 34, borderRadius: 9, background: "var(--surface2)", display: "grid", placeItems: "center", flex: "none" }}>
                <span className="cu-esq" style={{ width: 16, height: 16, borderRadius: 4 }} />
              </span>
              <span className="cu-txt">
                <span className="cu-esq" style={{ width: `${46 - i * 4}%`, height: 14 }} />
                <span className="cu-esq" style={{ width: "68%", height: 12, marginTop: 6 }} />
              </span>
              <Chevron />
            </span>
          </li>
        ))}
      </ul>
      <p className="cu-mini cu-asist-pie-otros">{t("app_cuenta_asistentes_pie_otros")}</p>
      <p className="cu-asist-mcp-enlace">
        <span style={{ color: "var(--accent)", fontWeight: 600 }}>{t("app_cuenta_asistentes_ver_que_puede_hacer")}</span>
      </p>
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

  // El perfil ya lo resolvió la sesión una sola vez: aquí no se pide otra vez.
  const { yo } = useSesion();
  const yoRef = useRef(yo);
  useEffect(() => { yoRef.current = yo; }, [yo]);

  const cargar = useCallback(async (cliente: SupabaseClient): Promise<EstadoLista> => {
    try {
      // Primero la sesión local y los permisos: así los grants no retienen el candado de Auth.
      await cliente.auth.getSession().catch(() => undefined);
      const permisosPromise = getPermisosMcp().catch(() => null);
      const [grants, permisosRes] = await Promise.all([getGrantsOAuth(cliente), permisosPromise]);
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
        aal2: Boolean(yoRef.current?.aal2),
      };
    } catch {
      return { tipo: "error" };
    }
  }, []);

  const aal2 = yo ? Boolean(yo.aal2) : (estado.tipo === "listo" ? estado.aal2 : false);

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

  const scrollListaRef = useRef(0);

  const sincronizarVista = useCallback(() => {
    const guia = buscarCapa("asist:guia:");
    if (guia) {
      const proveedor = guia.slice("asist:guia:".length) as ProveedorId;
      setVista({ tipo: "guia", proveedor });
      return;
    }
    const detalle = buscarCapa("asist:detalle:");
    if (detalle) {
      const clientId = detalle.slice("asist:detalle:".length);
      setVista({ tipo: "detalle", clientId });
      return;
    }
    setVista({ tipo: "lista" });
    setConfirmandoId(null);
    setCopiadoUrl(false);
    setCopiadoCliente(false);
    setErrorPermiso(null);
    setErrorRevocar(null);
    const y = scrollListaRef.current;
    requestAnimationFrame(() => window.scrollTo(0, y));
  }, []);

  useEffect(() => {
    let vivo = true;
    queueMicrotask(() => { if (vivo) sincronizarVista(); });
    const quitar = suscribirCapas(sincronizarVista);
    return () => {
      vivo = false;
      quitar();
    };
  }, [sincronizarVista]);

  const irALista = () => {
    cerrarCapaPrefijo("asist:");
    setVista({ tipo: "lista" });
    setConfirmandoId(null);
    setCopiadoUrl(false);
    setCopiadoCliente(false);
    setErrorPermiso(null);
    setErrorRevocar(null);
    const y = scrollListaRef.current;
    requestAnimationFrame(() => window.scrollTo(0, y));
  };

  const abrirGuia = (proveedor: ProveedorId) => {
    scrollListaRef.current = window.scrollY || 0;
    empujarCapa(`asist:guia:${proveedor}`);
    setVista({ tipo: "guia", proveedor });
    setCopiadoUrl(false);
    setCopiadoCliente(false);
    window.scrollTo(0, 0);
  };

  const abrirDetalle = (clientId: string) => {
    scrollListaRef.current = window.scrollY || 0;
    empujarCapa(`asist:detalle:${clientId}`);
    setVista({ tipo: "detalle", clientId });
    setConfirmandoId(null);
    setErrorPermiso(null);
    setErrorRevocar(null);
    window.scrollTo(0, 0);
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
      irALista();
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
    cuerpo = <EsqueletoAsistentes />;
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
        <button type="button" className="cu-asist-volver" onClick={() => irALista()}>
          {`‹ ${t("app_cuenta_asistentes_volver")}`}
        </button>
        <h2 className="cu-h2">{prov.nombre}</h2>
        <p className="cu-frase">{t(prov.dispKey)}</p>
        <p className="cu-etiqueta">{t("app_cuenta_asistentes_direccion")}</p>
        <BotonCopiar
          valor={URL_MCP}
          etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
          etiquetaCopiado={t("app_cuenta_asistentes_copiada")}
          copiado={copiadoUrl}
          onCopiar={() => void copiarDireccion()}
        />
        {prov.clientId && (
          <div className="cu-asist-cliente">
            <p className="cu-etiqueta">{t("app_cuenta_asistentes_id_cliente")}</p>
            <BotonCopiar
              valor={prov.clientId}
              etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
              etiquetaCopiado={t("app_cuenta_asistentes_copiado")}
              copiado={copiadoCliente}
              onCopiar={() => void copiarIdCliente(prov.clientId!)}
            />
          </div>
        )}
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
      const nombre = nombreAsistente(grantActivo, t("app_cuenta_asistentes_sin_nombre"));
      const cuando = fechaConectado(grantActivo.granted_at, idioma);
      const borradores = Boolean(estado.permisos[clientId]);
      const revocando = revocandoId === clientId;
      const confirmando = confirmandoId === clientId;

      cuerpo = (
        <div className="cu-asist-vista cu-asist-detalle">
          <button type="button" className="cu-asist-volver" onClick={() => irALista()}>
            {`‹ ${t("app_cuenta_asistentes_volver")}`}
          </button>
          <h2 className="cu-h2">{nombre}</h2>
          {cuando && <p className="cu-frase">{t("app_cuenta_asistentes_conectado", { fecha: cuando })}</p>}

          <section className="cu-card cu-asist-card">
            <h3 className="cu-plan-nombre">{t("app_cuenta_asistentes_puede_leer")}</h3>
            <p className="cu-plan-detalle">{t("app_cuenta_asistentes_leer_estrategias")}</p>
            <p className="cu-plan-detalle">{t("app_cuenta_asistentes_leer_resultados")}</p>
          </section>

          <section className="cu-card cu-asist-card">
            <h3 className="cu-plan-nombre">{t("app_cuenta_asistentes_puede_escribir")}</h3>
            <div className="cu-fila-int cu-asist-permiso">
              <span className="cu-txt">
                <b>{t("app_cuenta_asistentes_borradores_titulo")}</b>
                <small>{t("app_cuenta_asistentes_borradores_desc")}</small>
              </span>
              <Interruptor
                activo={borradores}
                etiqueta={t("app_cuenta_asistentes_borradores_aria", { nombre })}
                desactivado={revocandoId !== null || Boolean(guardandoPermisos[clientId])}
                onCambio={(activo) => void cambiarBorradores(grantActivo, activo)}
              />
            </div>
          </section>

          {aal2 && !estado.confirmados[clientId] && (
            <section className="cu-card cu-asist-card">
              <p className="cu-plan-detalle">{t("app_cuenta_asistentes_confirmar_codigo_desc")}</p>
              <button
                type="button"
                className="cu-btn-app"
                disabled={Boolean(confirmandoCodigo[clientId]) || revocandoId !== null}
                onClick={() => void confirmarAsistente(grantActivo)}
              >
                {t("app_cuenta_asistentes_confirmar_codigo")}
              </button>
            </section>
          )}
          {errorPermiso && (
            <p className="cu-error" role="alert">
              {errorPermiso}
            </p>
          )}

          <section className="cu-card cu-asist-card">
            <h3 className="cu-plan-nombre">{t("app_cuenta_asistentes_no_envia_titulo")}</h3>
            <p className="cu-plan-detalle">{t("app_cuenta_asistentes_no_envia_datos")}</p>
          </section>

          <div className="cu-asist-desconectar">
            {confirmando ? (
              <section className="cu-card cu-asist-conf">
                <p>{t("app_cuenta_asistentes_confirmar_texto")}</p>
                <div className="cu-dos-btn">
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
                    className="cu-btn-app neutro"
                    disabled={revocandoId !== null}
                    onClick={() => setConfirmandoId(null)}
                  >
                    {t("common_cancelar")}
                  </button>
                </div>
              </section>
            ) : (
              <button
                type="button"
                className="cu-btn-app peligro cu-asist-quita"
                aria-label={t("app_cuenta_asistentes_desconectar_aria", { nombre })}
                disabled={revocandoId !== null}
                onClick={() => {
                  setErrorRevocar(null);
                  setConfirmandoId(clientId);
                }}
              >
                {t("app_cuenta_asistentes_desconectar_nombre", { nombre })}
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
        <div className="cu-asist-vista cu-asist-lista">
          {estado.grants.length > 0 ? (
            <>
              <ul className="cu-grupo cu-asist-conectados">
                {estado.grants.map((grant) => {
                  const prov = proveedorPorNombre(grant.client?.name);
                  const nombre = nombreAsistente(grant, t("app_cuenta_asistentes_sin_nombre"));
                  return (
                    <li key={grant.client.id}>
                      <button
                        type="button"
                        className="cu-celda cu-asist-fila"
                        onClick={() => abrirDetalle(grant.client.id)}
                      >
                        <MarcaProveedor proveedor={prov} />
                        <span className="cu-txt">
                          <b>{nombre}</b>
                          {aal2 && !estado.confirmados[grant.client.id] && (
                            <small>{t("app_cuenta_asistentes_confirmar_codigo")}</small>
                          )}
                        </span>
                        <Chevron />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {libres.length > 0 && <p className="cu-sec-t cu-asist-cab">{t("app_cuenta_asistentes_conectar_otro")}</p>}
            </>
          ) : (
            <section className="cu-card cu-asist-vacio">
              <h2>{t("app_cuenta_asistentes_vacio_titulo")}</h2>
              <p>{t("app_cuenta_asistentes_vacio_texto")}</p>
              <BotonCopiar
                valor={URL_MCP}
                etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
                etiquetaCopiado={t("app_cuenta_asistentes_copiada")}
                copiado={copiadoUrl}
                onCopiar={() => void copiarDireccion()}
              />
            </section>
          )}

          {libres.length > 0 && (
            <ul className="cu-grupo cu-asist-proveedores">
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
                      <span className="cu-txt">
                        <b>{prov.nombre}</b>
                        <small>{t(prov.dispKey)}</small>
                      </span>
                      <Chevron />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="cu-mini cu-asist-pie-otros">{t("app_cuenta_asistentes_pie_otros")}</p>
          {estado.grants.length > 0 && (
            <BotonCopiar
              valor={URL_MCP}
              etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
              etiquetaCopiado={t("app_cuenta_asistentes_copiada")}
              copiado={copiadoUrl}
              onCopiar={() => void copiarDireccion()}
            />
          )}
          <p className="cu-asist-mcp-enlace">
            <Link href="/mcp" prefetch={false}>{t("app_cuenta_asistentes_ver_que_puede_hacer")}</Link>
          </p>
        </div>
      );
    }
  }

  const grantTitulo = estado.tipo === "listo" && vista.tipo === "detalle"
    ? estado.grants.find((g) => g.client.id === vista.clientId)
    : undefined;
  const tituloBarra = grantTitulo
    ? nombreAsistente(grantTitulo, t("app_cuenta_asistentes_sin_nombre"))
    : vista.tipo === "guia"
      ? PROVEEDORES[vista.proveedor].nombre
      : t("app_cuenta_asistentes_titulo");
  const enSubvista = Boolean(grantTitulo) || vista.tipo === "guia";

  return (
    <>
      <BarraCuenta
        titulo={tituloBarra}
        onVolver={enSubvista ? () => irALista() : undefined}
        etiquetaVolver={enSubvista ? t("app_cuenta_asistentes_volver") : undefined}
      />
      <CuerpoCuenta llega={estado.tipo === "listo"}>{cuerpo}</CuerpoCuenta>
    </>
  );
}

export function AsistentesCuenta() {
  if (!asistentesMcpHabilitado()) return null;
  return <AsistentesCuentaContenido />;
}
