"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAhora } from "@/lib/reloj";
import { Esqueleto, Vacio } from "../_panel/ui";
import { CarteraIbkr } from "./CarteraIbkr";
import { Carga } from "./Comun";
import { ContenidoVivo } from "./EnVivo";
import { Grafica, serieComun, ventaja } from "./Grafica";
import { aNumero, dinero, fecha, horaES, horaNY, peso, razon, tonoDe } from "./formato";
import { useCarteraEnHoy } from "./preferencias";
import { subDecision, subRevision, tituloDecision, type Traducir } from "./textos";
import type { CarteraAgente, CicloActual, Despertar, Hoy, InformeDetalle, ResumenInforme } from "./tipos";
import { useCarga } from "./useCarga";

// Lo que está en curso se ve avanzar sin recargar la pantalla.
const REFRESCO_MS = 30_000;

const ICO_AMPLIAR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5l-6 6M4.5 19.5l6-6" />
  </svg>
);

/** Qué está haciendo el agente, en una palabra y lo que implica. La parada manda sobre todo lo demás. */
export function estadoDelAgente(e: Hoy["estado"]): { titulo: string; sub: string; parado: boolean } {
  if (e.parada) return { titulo: "parado", sub: e.parada_motivo ?? "", parado: true };
  if (e.modo === "pausa") return { titulo: "pausa", sub: "", parado: false };
  if (e.sombra) return { titulo: "sombra", sub: "", parado: false };
  return { titulo: e.modo === "defensivo" ? "defensivo" : "activo", sub: "", parado: false };
}

/** Fecha del máximo solo si la serie lo vio nacer: si ya venía en su primer punto, la fecha es anterior y se omite. */
export function fechaMaximoConocida(serie: Hoy["serie"], valorMaximo: string | number): string | null {
  const objetivo = aNumero(valorMaximo);
  if (!serie.length || !(objetivo > aNumero(serie[0].valor_maximo))) return null;
  return serie.find(p => aNumero(p.valor_maximo) >= objetivo)?.fecha ?? null;
}

/** El próximo despertar en el futuro, si el programa trae alguno. */
export function proximoDespertar(despertares: Despertar[], ahoraMs: number): Despertar | null {
  const futuros = despertares
    .filter(d => Date.parse(d.hora) > ahoraMs)
    .sort((a, b) => Date.parse(a.hora) - Date.parse(b.hora));
  return futuros[0] ?? null;
}

function EstadoAhora({ hoy, pensando, ahora, locale, t }: { hoy: Hoy; pensando: boolean; ahora: number; locale: string; t: Traducir }) {
  const e = hoy.estado;
  const { titulo, sub } = estadoDelAgente(e);
  const proximo = proximoDespertar(hoy.despertares, ahora);
  const tituloTxt = pensando && !e.parada ? t("pnl_agente_ahora_pensando") : t(`pnl_agente_hoy_estado_${titulo}`);
  const pie = titulo === "parado"
    ? (sub || t("pnl_agente_hoy_estado_parado_sub"))
    : pensando ? t("pnl_agente_ahora_en_directo")
    : !e.ia_activa ? t("pnl_agente_hoy_ia_apagada_sub")
    : titulo === "pausa" ? t("pnl_agente_hoy_estado_pausa_sub")
    : proximo ? t("pnl_agente_ahora_proximo", { fecha: fecha(proximo.fecha, locale), hora: horaNY(proximo.hora, locale), horaEs: horaES(proximo.hora, locale) })
    : t(`pnl_agente_hoy_estado_${titulo}_sub`);
  return (
    <p className={["pa-estado", titulo === "parado" ? "parado" : ""].filter(Boolean).join(" ")}>
      <b>{tituloTxt}</b>
      <span className="pa-pie-line">{pie}</span>
    </p>
  );
}

function CarteraLista({ c, hoy, locale, t }: { c: CarteraAgente; hoy: Hoy; locale: string; t: Traducir }) {
  const total = aNumero(c.valor_total);
  const pesoCaja = total > 0 ? aNumero(c.caja) / total : 0;
  const lista = [...c.posiciones].sort((a, b) => aNumero(b.peso) - aNumero(a.peso));
  const formatoNum = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }),
    [locale],
  );
  const fechaMaximo = fechaMaximoConocida(hoy.serie, c.valor_maximo);
  const pieMaximo = fechaMaximo && aNumero(c.valor_maximo) > 0
    ? t("pnl_agente_ahora_maximo", {
        caida: peso(Math.abs(aNumero(c.caida_desde_maximo)), locale),
        valor: dinero(c.valor_maximo, locale), fecha: fecha(fechaMaximo, locale),
      })
    : t("pnl_agente_ahora_maximo_sin", {
        caida: peso(Math.abs(aNumero(c.caida_desde_maximo)), locale), valor: dinero(c.valor_maximo, locale),
      });
  return (
    <section className="pa-cartera">
      <div className="pa-h"><h2>{lista.length ? t("pnl_agente_hoy_cartera_cab", { n: lista.length }) : t("pnl_agente_hoy_cartera_vacia_cab")}</h2></div>
      {lista.length > 0 && (
        <div className="pa-reparto" aria-hidden="true">
          {lista.map((p, k) => (
            <i key={p.ticker} style={{ flex: `${Math.max(0.5, aNumero(p.peso) * 100)} 1 0%`, opacity: 1 - k * 0.24 }} />
          ))}
          <i className="caja" style={{ flex: `${Math.max(0.5, pesoCaja * 100)} 1 0%` }} />
        </div>
      )}
      <ul className="pa-filas">
        {lista.map(p => (
          <li key={p.ticker}>
            <Link className="pa-fila" href={`/admin/alpha/fichas/${encodeURIComponent(p.ticker)}`}>
              <span className="c">
                <b>{p.ticker}<i>{formatoNum.format(aNumero(p.acciones))}</i></b>
                <small>{dinero(p.valor, locale)}, {peso(p.peso, locale)}</small>
              </span>
              <span className={["d", tonoDe(p.rentabilidad)].filter(Boolean).join(" ")}>{razon(p.rentabilidad, locale)}</span>
            </Link>
          </li>
        ))}
        <li>
          <div className="pa-fila">
            <span className="c">
              <b>{t("pnl_agente_hoy_caja")}</b>
              <small>{dinero(c.caja, locale)}, {peso(pesoCaja, locale)}</small>
            </span>
          </div>
        </li>
      </ul>
      {lista.length === 0
        ? <p className="pa-pie-line">{t("pnl_agente_hoy_sin_posiciones")}</p>
        : <p className="pa-pie-line">{pieMaximo}</p>}
    </section>
  );
}

function Ultima({ hoy, locale, t }: { hoy: Hoy; locale: string; t: Traducir }) {
  const u = hoy.ultima_decision;
  const rev = hoy.ultima_revision ?? null;
  const tituloU = useMemo(() => (u ? tituloDecision(u.operaciones, u.tipo, t, locale) : ""), [u, t, locale]);
  const revEsDecision = Boolean(rev && rev.tipo === "decision" && u && rev.decision_id === u.id);
  const mostrarRev = Boolean(rev && !revEsDecision);
  const hrefRev = rev
    ? rev.informe_id !== null ? `/admin/alpha/informes/${rev.informe_id}`
      : rev.decision_id !== null ? `/admin/alpha/decisiones/${rev.decision_id}` : null
    : null;
  const cuerpoRev = rev ? (
    <span className="c">
      <b>{t("pnl_agente_revision_titulo")}<i>{fecha(rev.fecha, locale)}</i></b>
      <small>{subRevision(rev, t)}</small>
    </span>
  ) : null;
  return (
    <section className="pa-ultima">
      <div className="pa-h"><h2>{t("pnl_agente_hoy_ultima_cab")}</h2></div>
      <ul className="pa-filas">
        {mostrarRev && rev && (
          <li>
            {hrefRev ? (
              <Link className="pa-fila linea" href={hrefRev}>{cuerpoRev}</Link>
            ) : (
              <div className="pa-fila linea">{cuerpoRev}</div>
            )}
          </li>
        )}
        {(u || !mostrarRev) && (
          <li>
            {u ? (
              <Link className="pa-fila linea" href={`/admin/alpha/decisiones/${u.id}`}>
                <span className="c">
                  <b>{tituloU}<i>{fecha(u.fecha, locale)}</i></b>
                  <small>{subDecision(u, t, fecha(u.fecha, locale))}</small>
                </span>
              </Link>
            ) : (
              <div className="pa-fila linea">
                <span className="c">
                  <b>{t("pnl_agente_hoy_ultima_vacio")}</b>
                  <small>{t("pnl_agente_hoy_ultima_vacio_texto")}</small>
                </span>
              </div>
            )}
          </li>
        )}
        <li>
          <Link className="pa-fila" href="/admin/alpha/decisiones">
            <span className="c"><b>{t("pnl_agente_hoy_todas")}</b></span>
            <span className="d">{String(hoy.decisiones_total)}</span>
          </Link>
        </li>
      </ul>
    </section>
  );
}

/** El último informe de sesión, en primera persona: título y su primer párrafo tal cual. */
function UltimoInforme({ resumen, locale, t }: { resumen: ResumenInforme; locale: string; t: Traducir }) {
  const detalle = useCarga<InformeDetalle>(`/v1/informes/${resumen.id}`);
  const primero = (detalle.datos?.cuerpo ?? "").split(/\n{2,}/).map(s => s.trim()).filter(Boolean)[0] ?? "";
  const extracto = primero.length > 170 ? `${primero.slice(0, 170).trimEnd()}…` : primero;
  return (
    <section className="pa-ultima">
      <div className="pa-h"><h2>{t("pnl_agente_inf_ultimo_cab")}</h2></div>
      <ul className="pa-filas">
        <li>
          <Link className="pa-fila linea" href={`/admin/alpha/informes/${resumen.id}`}>
            <span className="c">
              <b>{resumen.titulo}<i>{fecha(resumen.fecha_ny, locale)}</i></b>
              <small>{extracto || t(`pnl_agente_inf_tipo_${resumen.tipo}`)}</small>
            </span>
          </Link>
        </li>
      </ul>
    </section>
  );
}

function Dinero({ hoy, c, locale, t }: { hoy: Hoy; c: CarteraAgente; locale: string; t: Traducir }) {
  const serie = hoy.serie;
  const primero = serie[0] ? aNumero(serie[0].valor_total) : 0;
  const ultimoP = serie[serie.length - 1];
  const cambio = primero !== 0 && ultimoP ? aNumero(ultimoP.valor_total) / primero - 1 : null;
  const comun = serieComun(serie, hoy.serie_spy);
  const puntos = ventaja(comun);
  return (
    <section className="pa-dinero">
      <div className="pa-cifra2">{dinero(c.valor_total, locale)}</div>
      {cambio !== null && serie[0] && ultimoP && (
        <p className="pa-pie-line">
          <span className={tonoDe(cambio)}>{razon(cambio, locale)}</span>{" "}
          {t("pnl_agente_hoy_desde", { fecha: fecha(serie[0].fecha, locale) })}
          {" · "}{t("pnl_agente_ahora_cierre", { fecha: fecha(ultimoP.fecha, locale) })}
        </p>
      )}
      <Grafica serie={serie} serieSpy={hoy.serie_spy} />
      {puntos !== null && comun.length > 0 && (
        <p className="pa-pie-line">{t("pnl_agente_ahora_ventaja", {
          puntos: razon(puntos / 100, locale), fecha: fecha(comun[comun.length - 1].fecha, locale),
        })}</p>
      )}
    </section>
  );
}

function Contenido({ hoy, locale, t }: { hoy: Hoy; locale: string; t: Traducir }) {
  const [carteraEnHoy] = useCarteraEnHoy();
  const c = "error" in hoy.cartera ? null : hoy.cartera;
  const ahora = useAhora();
  const [vivoAbierto, setVivoAbierto] = useState(false);
  const botonVivo = useRef<HTMLButtonElement>(null);
  const ciclo = useCarga<CicloActual>(vivoAbierto ? null : "/v1/ciclo/actual", REFRESCO_MS);
  const informes = useCarga<{ items: ResumenInforme[] }>("/v1/informes", REFRESCO_MS);
  const ultimoInf = informes.datos?.items?.[0] ?? null;
  const cerrarVivo = useCallback(() => {
    setVivoAbierto(false);
    botonVivo.current?.focus();
  }, []);

  useEffect(() => {
    if (!vivoAbierto) return;
    const previo = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const alTecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrarVivo(); };
    window.addEventListener("keydown", alTecla);
    return () => {
      document.body.style.overflow = previo;
      window.removeEventListener("keydown", alTecla);
    };
  }, [vivoAbierto, cerrarVivo]);

  return (
    <>
      <div className="pa-ahora">
        <div className="pa-ahora-izq">
          <EstadoAhora hoy={hoy} pensando={Boolean(ciclo.datos?.en_curso)} ahora={ahora} locale={locale} t={t} />
          <div className="pa-abrir">
            <button ref={botonVivo} type="button" className="pa-btn" onClick={() => setVivoAbierto(true)}
              aria-haspopup="dialog" aria-expanded={vivoAbierto}>
              {ICO_AMPLIAR}{t("pnl_agente_ver_vivo")}
            </button>
          </div>
          {c ? <Dinero hoy={hoy} c={c} locale={locale} t={t} /> : (
            <Vacio titulo={t("pnl_agente_hoy_cartera_error")} texto={"error" in hoy.cartera ? hoy.cartera.error : undefined} />
          )}
        </div>
        <div className="pa-ahora-der">
          <Ultima hoy={hoy} locale={locale} t={t} />
          {informes.estado === "cargando" && <Esqueleto filas={2} etiqueta={t("pnl_agente_cargando")} />}
          {ultimoInf && <UltimoInforme resumen={ultimoInf} locale={locale} t={t} />}
          {c && <CarteraLista c={c} hoy={hoy} locale={locale} t={t} />}
          {carteraEnHoy === true && <CarteraIbkr />}
        </div>
        <p className="pnl-pie-grupo pa-pie">{t("pnl_agente_pie_papel")}</p>
      </div>
      {vivoAbierto && (
        <section className="pa-vivo-lleno" role="dialog" aria-modal="true" aria-label={t("pnl_agente_envivo")}>
          <ContenidoVivo alCerrar={cerrarVivo} />
        </section>
      )}
    </>
  );
}

export default function VistaHoy() {
  const t = useTranslations();
  const locale = useLocale();
  const carga = useCarga<Hoy>("/v1/hoy", REFRESCO_MS);
  return <Carga {...carga} filas={5}>{hoy => <Contenido hoy={hoy} locale={locale} t={t} />}</Carga>;
}
