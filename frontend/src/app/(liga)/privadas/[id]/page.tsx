"use client";

import Link from "next/link";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import { normalizeLocale, type Locale } from "@/i18n/locale";
import { useConfirmar } from "@/components/Confirmar";
import { ErrorLiga, HaloAmbiental, tinteEscudo } from "../../_ui";
import { useGomaEscritorio } from "../../_ui/gomaEscritorio";
import { Escudo } from "../../_ui/Escudo";
import { EsqueletoRanking, ListaRanking, type EntradaRanking, type FilaRanking, type ModoRanking } from "../../liga/ListaRanking";
import { SegmentoLiga } from "../../liga/SegmentoLiga";
import { expulsarDeLiga, rotarCodigoLiga, salirLiga, verLiga, type LigaDetalle, type MiembroLiga } from "@/lib/liga/api";
import { invalidar, useCache } from "@/lib/liga/cache";
import { precargarFicha } from "@/lib/liga/ficha";
import { guardarVolver } from "@/lib/liga/volver";
import { fecha, signo } from "@vennett/liga-dominio";
import { useSesionRequerida } from "../../_sesion/SesionContext";
import { HojaInvitar, HojaMetodo, HojaMiembros } from "../Hojas";
import { PaginadorLigas } from "../PaginadorLigas";
import { useLigaIdContexto, usePrivadas } from "../PrivadasContext";
import {
  ordenJornada, ordenTabla, puedeVerse, resultadoEnJornada, resumenPuesto, sinResultadoJornada,
  type PanelPrivada, type PendienteJornada, type ResumenPuesto,
} from "../ranking";
import { SelectorJornada } from "../SelectorJornada";
import "../privadas.css";

function Chevron() {
  return (
    <svg className="pv-chev" viewBox="0 0 8 14" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m1.5 1.5 5 5.5-5 5.5" />
    </svg>
  );
}

/** Pila de hasta 5 escudos solapados; al tocarla abre la hoja de miembros. */
function PilaEscudos({
  miembros,
  nombreLiga,
  alPulsar,
}: {
  miembros: readonly MiembroLiga[];
  nombreLiga: string;
  alPulsar: () => void;
}) {
  const t = useTranslations();
  if (miembros.length === 0) return null;
  const maxVisibles = 5;
  const ordenados = [...miembros.filter((m) => m.estrategia), ...miembros.filter((m) => !m.estrategia)];
  const sobran = ordenados.length > maxVisibles ? ordenados.length - (maxVisibles - 1) : 0;
  const visibles = sobran > 0 ? ordenados.slice(0, maxVisibles - 1) : ordenados;

  return (
    <button
      type="button"
      className="pv-pila-btn"
      aria-label={t("app_liga_privadas_miembros_de", { nombre: nombreLiga })}
      onClick={alPulsar}
    >
      <span className="pv-pila">
        {visibles.map((m) =>
          m.estrategia ? (
            <span key={m.alias} className="pv-pila-item pv-pila-escudo">
              <Escudo valor={m.estrategia.escudo} baldosa tamano={34} etiqueta={m.estrategia.nombre} />
            </span>
          ) : (
            <span key={m.alias} className="pv-pila-item pv-pila-inicial" aria-hidden="true">
              {(m.alias[0] ?? "?").toLocaleUpperCase()}
            </span>
          ),
        )}
        {sobran > 0 && (
          <span className="pv-pila-item pv-pila-inicial" aria-hidden="true">{`+${sobran}`}</span>
        )}
      </span>
    </button>
  );
}

function formatoPuntos(valor: number, locale: Locale): string {
  return signo(Math.abs(valor), 1, locale).replace(/^\+/, "");
}

/** Puesto grande y ventaja o distancia frente al líder, calcado a HeroPuesto de la app. */
function HeroPuesto({
  resumen,
  panel,
  jornadaNumero,
  esActual,
  locale,
}: {
  resumen: ResumenPuesto;
  panel: PanelPrivada;
  jornadaNumero: number | null;
  esActual: boolean;
  locale: Locale;
}) {
  const t = useTranslations();

  if (!resumen.participa) {
    if (panel === "tabla") return null;
    const titulo = !esActual && jornadaNumero !== null
      ? t("app_liga_privadas_no_participaste_j", { numero: jornadaNumero })
      : t("app_liga_privadas_sin_res_semana");
    const nota = !esActual
      ? t("app_liga_privadas_no_estaba_apuntada")
      : resumen.tieneEstrategia
        ? t("app_liga_privadas_esperando_cierre")
        : t("app_liga_privadas_no_estaba_apuntada");
    return (
      <div className="pv-hero">
        <div className="pv-hero-meta">
          <p className="pv-hero-titulo">{titulo}</p>
          <p className="pv-hero-sub">{nota}</p>
        </div>
      </div>
    );
  }

  const deCuantos = panel === "tabla"
    ? t("app_liga_privadas_de_temporada", { total: resumen.total })
    : esActual || jornadaNumero === null
      ? t("app_liga_privadas_de_semana", { total: resumen.total })
      : t("app_liga_privadas_de_jornada", { total: resumen.total, numero: jornadaNumero });

  const fraseMargen = resumen.margen !== null && resumen.rival
    ? Math.round(resumen.margen * 10) === 0
      ? t("app_liga_privadas_empate_con", { alias: resumen.rival })
      : resumen.esLider
        ? t("app_liga_privadas_delante_de", {
            puntos: formatoPuntos(resumen.margen, locale),
            alias: resumen.rival,
          })
        : t("app_liga_privadas_a_puntos_de", {
            puntos: formatoPuntos(resumen.margen, locale),
            alias: resumen.rival,
          })
    : null;

  return (
    <div className="pv-hero">
      <span className={`pv-hero-puesto num${resumen.esLider ? " lider" : ""}`}>
        {t("app_liga_privadas_ordinal", { puesto: resumen.puesto })}
      </span>
      <div className="pv-hero-meta">
        <p className="pv-hero-titulo">{deCuantos}</p>
        {fraseMargen && <p className="pv-hero-sub">{fraseMargen}</p>}
      </div>
    </div>
  );
}

/** Bloque «Sin resultado» con el motivo por miembro y acceso a crear estrategia si falta. */
function SeccionSinResultado({
  pendientes,
  jornada,
}: {
  pendientes: readonly PendienteJornada[];
  jornada: number | null;
}) {
  const t = useTranslations();
  if (pendientes.length === 0) return null;

  return (
    <section className="pv-sin-res">
      <div className="pv-sin-res-cab">
        <h3 className="pv-sin-res-titulo">{t("app_liga_privadas_sin_resultado")}</h3>
        <span className="pv-sin-res-cuenta num">{pendientes.length}</span>
      </div>
      <ul className="pv-sin-res-lista">
        {pendientes.map(({ miembro: m, motivo }) => {
          const subtitulo = motivo === "no_estaba" && jornada !== null
            ? t("app_liga_privadas_no_estaba_j", { numero: jornada })
            : motivo === "esperando_cierre"
              ? t("app_liga_privadas_esperando_cierre")
              : m.es_yo
                ? t("app_liga_privadas_crear_nota")
                : t("app_liga_privadas_sin_estrategia");
          return (
            <li className="pv-pendiente" key={m.alias}>
              <span className="pv-pendiente-texto">
                <b>{m.es_yo ? t("app_liga_privadas_tu") : m.alias}</b>
                <small>{subtitulo}</small>
              </span>
              {m.es_yo && motivo === "sin_estrategia" && (
                <Link className="pv-enlace-fila" href="/crear">{t("app_liga_privadas_crear_accion")}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function PrivadaDetalle() {
  const t = useTranslations();
  const { confirmar, dialogo } = useConfirmar();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const formatDate = (value: string) => fecha(value, new Date(), locale);
  const ctxPrivadas = usePrivadas();
  const ctxLiga = useLigaIdContexto();
  const params = useParams<{ id?: string }>();
  const id = ctxLiga?.id ?? params.id ?? "";
  const router = useRouter();
  const { estado: estadoSesion } = useSesionRequerida(`/privadas/${id}`);
  const estado = ctxPrivadas?.estado ?? estadoSesion;

  const debeUsarPaginador = !ctxLiga?.enPaginador && Boolean(ctxPrivadas?.enMarco) && !ctxPrivadas?.esEscritorio;

  const { datos: liga, cargando, fallo, refrescar: cargar } = useCache<LigaDetalle | string>(
    !debeUsarPaginador && estado === "dentro" && id ? `liga:${id}` : null,
    () => verLiga(id),
    120000,
  );

  const [panel, setPanel] = useState<PanelPrivada>("semana");
  const [selJornada, setSelJornada] = useState<{ id: string; numero: number } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [hojaMetodo, setHojaMetodo] = useState(false);
  const [hojaInvitar, setHojaInvitar] = useState(false);
  const [hojaMiembros, setHojaMiembros] = useState(false);
  const [principal, setPrincipal] = useState<HTMLDivElement | null>(null);
  useGomaEscritorio(principal);

  if (debeUsarPaginador) {
    return <PaginadorLigas idInicial={id} />;
  }

  const detalle = typeof liga === "object" && liga ? liga : null;

  async function gestionar(accion: () => Promise<unknown>, salir = false) {
    setAviso(null);
    const r = await accion();
    if (typeof r === "string") { setAviso(r); return; }
    invalidar("mis-ligas");
    ctxPrivadas?.recargar();
    if (salir) {
      invalidar(`liga:${id}`);
      router.push("/privadas");
    } else {
      setCopiado(false);
      cargar();
    }
  }

  const copiar = async () => {
    if (!detalle?.codigo) return;
    try { await navigator.clipboard.writeText(detalle.codigo); setCopiado(true); }
    catch { setAviso(t("private_leagues_copy_manually")); }
  };

  const rotar = async () => {
    if (!(await confirmar({ titulo: t("private_leagues_change_code_confirm"), texto: t("private_leagues_change_code_note"), aceptar: t("private_leagues_generate_code") }))) return;
    void gestionar(() => rotarCodigoLiga(id));
  };

  const expulsar = async (alias: string) => {
    if (!detalle) return;
    if (!(await confirmar({ titulo: t("private_leagues_remove_confirm", { alias }), texto: t("private_leagues_remove_body", { name: detalle.nombre }), aceptar: t("private_leagues_remove"), peligro: true }))) return;
    void gestionar(() => expulsarDeLiga(id, alias));
  };

  const salir = async () => {
    if (!detalle) return;
    if (!(await confirmar({ titulo: t("private_leagues_leave_title", { name: detalle.nombre }), texto: t("private_leagues_leave_body"), aceptar: t("private_leagues_leave"), peligro: true }))) return;
    void gestionar(() => salirLiga(id), true);
  };

  const miembros = detalle?.miembros ?? [];
  const jornadaEnCurso = detalle?.jornada_numero ?? null;
  const numerosJornadas = (() => {
    const set = new Set<number>();
    for (const j of detalle?.jornadas ?? []) set.add(j.numero);
    if (jornadaEnCurso != null) set.add(jornadaEnCurso);
    return Array.from(set).sort((a, b) => a - b);
  })();

  const jornadaSel = selJornada?.id === id ? selJornada.numero : null;
  const jornadaActiva =
    jornadaSel !== null && numerosJornadas.includes(jornadaSel)
      ? jornadaSel
      : jornadaEnCurso ?? numerosJornadas[numerosJornadas.length - 1] ?? null;
  const esActual = jornadaEnCurso !== null && jornadaActiva === jornadaEnCurso;
  const idxJornada = jornadaActiva !== null ? numerosJornadas.indexOf(jornadaActiva) : -1;
  const infoJornada = (detalle?.jornadas ?? []).find((j) => j.numero === jornadaActiva);
  const spJornada = esActual
    ? detalle?.sp500_mes != null
      ? Number(detalle.sp500_mes)
      : infoJornada?.sp_rentabilidad != null
        ? Number(infoJornada.sp_rentabilidad)
        : null
    : infoJornada?.sp_rentabilidad != null
      ? Number(infoJornada.sp_rentabilidad)
      : null;

  const filas = panel === "semana"
    ? ordenJornada(miembros, jornadaActiva, esActual)
    : ordenTabla(miembros);
  const pendientes = sinResultadoJornada(miembros, panel, jornadaActiva, esActual);
  const puesto = resumenPuesto(filas, miembros, panel, jornadaActiva, esActual);

  const abrir = (m: MiembroLiga) => {
    if (!puedeVerse(m) || !m.estrategia) {
      setAviso(t("app_liga_privadas_es_privada"));
      return;
    }
    guardarVolver(detalle?.nombre ?? t("ficha_volver_liga"), `/privadas/${id}`, m.estrategia.id);
    router.push(`/ficha/${m.estrategia.id}`);
  };
  const precargar = (m: MiembroLiga) => () => { if (puedeVerse(m) && m.estrategia) precargarFicha(m.estrategia.id); };

  const subtituloMiembro = (m: MiembroLiga) =>
    m.es_yo
      ? t("app_liga_privadas_tu")
      : puedeVerse(m)
        ? m.alias
        : t("app_liga_privadas_alias_privada", { alias: m.alias });

  const entradas: EntradaRanking[] = filas.map((m, i) => {
    if (panel === "semana") {
      const r = resultadoEnJornada(m, jornadaActiva, esActual);
      return {
        clave: m.alias,
        puesto: i + 1,
        nombre: m.estrategia.nombre,
        sub: subtituloMiembro(m),
        escudo: m.estrategia.escudo,
        serie: esActual ? m.serie_semana.map(Number) : [],
        vs: r?.diferencia ?? null,
        rentabilidad: r?.rentabilidad ?? null,
        tuya: m.es_yo,
        onAbrir: () => abrir(m),
        alAcercar: precargar(m),
      } satisfies FilaRanking;
    }
    return {
      clave: m.alias,
      puesto: i + 1,
      movimiento: m.movimiento,
      nombre: m.estrategia.nombre,
      sub: subtituloMiembro(m),
      escudo: m.estrategia.escudo,
      serie: m.serie_temporada.map(Number),
      vs: m.acumulado ? Number(m.acumulado.diferencia_pp) : m.dif_sp == null ? null : Number(m.dif_sp),
      rentabilidad: m.acumulado ? Number(m.acumulado.rentabilidad) : null,
      tuya: m.es_yo,
      onAbrir: () => abrir(m),
      alAcercar: precargar(m),
    } satisfies FilaRanking;
  });

  const hayProvisionales = miembros.some((m) => m.provisional === true);
  let pie: string | null = null;
  if (detalle) {
    if (panel === "semana") {
      pie = esActual && detalle.en_vivo
        ? t("app_liga_privadas_pie_vivo")
        : !esActual && jornadaActiva !== null
          ? t("app_liga_privadas_pie_jornada", { numero: jornadaActiva })
          : detalle.datos_hasta
            ? t("app_liga_privadas_pie_cierre", { fecha: formatDate(detalle.datos_hasta) })
            : null;
    } else if (detalle.jornada_numero != null && hayProvisionales) {
      pie = t("liga_clasificacion_provisional_nota", { numero: detalle.jornada_numero, total: detalle.jornada_total! });
    }
  }

  const nombreLiga = detalle?.nombre ?? ctxLiga?.resumen?.nombre ?? t("app_privadas_titulo");
  const nMiembros = detalle?.n_miembros ?? ctxLiga?.resumen?.n_miembros ?? 0;
  const miEstrategia = miembros.find((m) => m.es_yo)?.estrategia ?? null;
  const colorHalo = miEstrategia ? tinteEscudo(miEstrategia.escudo) : undefined;
  const subtituloLiga = nMiembros > 0
    ? miEstrategia
      ? t("private_leagues_people_with", { count: nMiembros, strategy: miEstrategia.nombre })
      : nMiembros === 1
        ? t("private_leagues_only_you")
        : t("private_leagues_people", { count: nMiembros })
    : null;

  const solitario = Boolean(detalle && detalle.n_miembros <= 1);
  const pintaHalo = ctxLiga?.activa !== false;

  return (
    <div className="pv-detalle">
      {pintaHalo && <HaloAmbiental pagina colorHex={colorHalo} />}

      <div className="pv-top">
        <div className="pv-top-texto">
          <h2 className="pv-nombre-liga">{nombreLiga}</h2>
          {subtituloLiga && <p className="pv-sub-liga">{subtituloLiga}</p>}
        </div>
        {miembros.length > 0 && (
          <PilaEscudos miembros={miembros} nombreLiga={nombreLiga} alPulsar={() => setHojaMiembros(true)} />
        )}
      </div>

      {estado === "cargando" || (cargando && !detalle) ? (
        <div style={{ marginTop: 12 }}><EsqueletoRanking filas={4} /></div>
      ) : (fallo || typeof liga === "string") && !detalle ? (
        <ErrorLiga
          titulo={t("private_leagues_detail_error")}
          mensaje={typeof liga === "string" ? liga : t("private_leagues_retry_later")}
          accion={{ texto: t("private_leagues_retry"), onClick: cargar }}
        />
      ) : detalle ? (
        <>
          <div className={`pv-dos${solitario ? " es-solitario" : ""}`}>
            <div className="pv-principal" ref={setPrincipal}>
              {solitario ? (
                <section className="pv-solitario" aria-labelledby={`pv-solo-${id}`}>
                  <h3 id={`pv-solo-${id}`} className="pv-solo-titulo">{t("app_liga_privadas_solo_estas_tu")}</h3>
                  <p className="pv-solo-sub">{t("app_liga_privadas_solo_estas_tu_d")}</p>
                  {detalle.codigo && (
                    <div className="pv-solo-tarjeta">
                      <span className="pv-solo-mini">{t("app_liga_privadas_codigo_liga")}</span>
                      <p className="pv-codigo-gr" aria-label={t("private_leagues_invite_code")}>{detalle.codigo}</p>
                      {/* Como la app: «Invitar» abre la hoja para compartir; sin ser dueño, copia el código. */}
                      <button type="button" className="pv-boton" onClick={detalle.es_dueno ? () => setHojaInvitar(true) : copiar}>
                        {detalle.es_dueno ? t("app_privadas_invitar")
                          : copiado ? t("private_leagues_code_copied") : t("private_leagues_copy_code")}
                      </button>
                      {detalle.es_dueno && (
                        <button type="button" className="pv-enlace pv-solo-cambiar" onClick={rotar}>
                          {t("app_privadas_codigo_cambiar")}
                        </button>
                      )}
                    </div>
                  )}
                  <div className="pv-acciones">
                    <button type="button" className="pv-fila-accion" onClick={() => setHojaMetodo(true)}>
                      <span>{t("app_liga_privadas_compara_t")}</span><Chevron />
                    </button>
                  </div>
                  {!detalle.es_dueno && (
                    <button type="button" className="pv-boton peligro" onClick={salir}>{t("app_liga_privadas_salir")}</button>
                  )}
                </section>
              ) : (
                <>
                  <HeroPuesto
                    resumen={puesto}
                    panel={panel}
                    jornadaNumero={jornadaActiva}
                    esActual={esActual}
                    locale={locale}
                  />

                  <SegmentoLiga
                    etiquetaGrupo={t("private_leagues_group_results")}
                    valor={panel}
                    onChange={setPanel}
                    opciones={[
                      { valor: "semana", etiqueta: t("app_liga_privadas_por_jornada") },
                      { valor: "tabla", etiqueta: t("app_liga_privadas_temporada") },
                    ]}
                  />

                  {panel === "semana" && jornadaActiva !== null && (
                    <SelectorJornada
                      numero={jornadaActiva}
                      total={detalle.jornada_total ?? jornadaActiva}
                      enCurso={esActual && (detalle.en_vivo || infoJornada?.estado === "formada")}
                      sp={spJornada}
                      puedeAnterior={idxJornada > 0}
                      puedeSiguiente={idxJornada >= 0 && idxJornada < numerosJornadas.length - 1}
                      alAnterior={() => {
                        if (idxJornada > 0) setSelJornada({ id, numero: numerosJornadas[idxJornada - 1] });
                      }}
                      alSiguiente={() => {
                        if (idxJornada >= 0 && idxJornada < numerosJornadas.length - 1) {
                          setSelJornada({ id, numero: numerosJornadas[idxJornada + 1] });
                        }
                      }}
                    />
                  )}

                  {entradas.length > 0 && (
                    <ListaRanking
                      key={panel}
                      cabecera={panel === "semana"
                        ? t("app_liga_privadas_con_resultado", { con: filas.length, total: detalle.n_miembros })
                        : t("app_liga_privadas_puntos_cerradas")}
                      modos={["rent", "vs"]}
                      etiquetas={{ vs: t("league_modo_vs"), rent: t("league_orden_rentabilidad") } satisfies Record<ModoRanking, string>}
                      entradas={entradas}
                    />
                  )}

                  <SeccionSinResultado pendientes={pendientes} jornada={jornadaActiva} />
                </>
              )}
            </div>

            {/* Acciones de la liga como en la app: Invitar, Miembros, Cómo se compara y Salir; en escritorio, panel lateral. */}
            <aside className="pv-lateral">
              {!solitario && <>
                {detalle.es_dueno && (
                  <button type="button" className="pv-boton" onClick={() => setHojaInvitar(true)}>{t("app_privadas_invitar")}</button>
                )}
                <div className="pv-acciones">
                  <button type="button" className="pv-fila-accion" onClick={() => setHojaMiembros(true)}>
                    <span>{t("app_privadas_miembros")}</span>
                    <span className="valor num">{detalle.n_miembros}</span>
                    <Chevron />
                  </button>
                  <button type="button" className="pv-fila-accion" onClick={() => setHojaMetodo(true)}>
                    <span>{t("app_liga_privadas_compara_t")}</span><Chevron />
                  </button>
                </div>
                {!detalle.es_dueno && (
                  <button type="button" className="pv-boton peligro" onClick={salir}>{t("app_liga_privadas_salir")}</button>
                )}
                {pie && <p className="lv-pie">{pie}</p>}
              </>}
              {aviso && <p className="pv-error" role="alert">{aviso}</p>}
            </aside>
          </div>

          <HojaMetodo abierta={hojaMetodo} onCerrar={() => setHojaMetodo(false)} consultado={detalle.consultado} />
          {detalle.es_dueno && (
            <HojaInvitar
              abierta={hojaInvitar}
              onCerrar={() => { setHojaInvitar(false); setAviso(null); }}
              liga={detalle}
              copiado={copiado}
              aviso={aviso}
              onCopiar={copiar}
              onRotar={rotar}
            />
          )}
          <HojaMiembros
            abierta={hojaMiembros}
            onCerrar={() => { setHojaMiembros(false); setAviso(null); }}
            liga={detalle}
            aviso={aviso}
            onExpulsar={expulsar}
          />
        </>
      ) : null}

      {dialogo}
    </div>
  );
}
