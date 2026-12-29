"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Buscador, Esqueleto, Vacio } from "../_panel/ui";
import { getAgente } from "./api";
import { NoDisponible, Pagina } from "./Comun";
import { fecha, horasNYyES } from "./formato";
import { subDecision, subRevision, tituloDecision } from "./textos";
import type { ListaDecisiones, ResumenDecision } from "./tipos";
import { useCarga } from "./useCarga";

const ESPERA_MS = 300;
const PAGINA = 100;

/** Marca en negrita suave las coincidencias de la búsqueda, como en la maqueta. */
export function marcado(texto: string, q: string): ReactNode {
  const limpia = q.trim();
  if (limpia.length < 2) return texto;
  const partes: ReactNode[] = [];
  let resto = texto;
  let clave = 0;
  for (;;) {
    const i = resto.toLowerCase().indexOf(limpia.toLowerCase());
    if (i < 0) break;
    if (i > 0) partes.push(resto.slice(0, i));
    partes.push(<mark key={clave++}>{resto.slice(i, i + limpia.length)}</mark>);
    resto = resto.slice(i + limpia.length);
  }
  partes.push(resto);
  return partes;
}

function extracto(d: ResumenDecision, q: string): string {
  const i = d.razonamiento.toLowerCase().indexOf(q.trim().toLowerCase());
  if (i < 0) return "";
  const desde = i > 30 ? d.razonamiento.indexOf(" ", i - 30) + 1 : 0;
  return `${desde > 0 ? "…" : ""}${d.razonamiento.slice(desde, i + 70).replace(/\s\S*$/, "")}…`;
}

export interface DecisionesProps {
  buscar?: boolean; embebida?: boolean;
  seleccionada?: number | null; onSeleccionar?: (id: number) => void; onAuto?: (id: number) => void;
  texto?: string; onTexto?: (v: string) => void;
}

/** Todas las decisiones agrupadas por mes, con buscador por empresa o por palabra del razonamiento.
 *  Embebida en el Diario elige para el panel de lectura; sola, cada fila lleva a su decisión. */
export default function Decisiones({ buscar = false, embebida = false, seleccionada = null, onSeleccionar, onAuto, texto, onTexto }: DecisionesProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [textoInterno, setTextoInterno] = useState("");
  const valor = texto ?? textoInterno;
  const cambiarTexto = onTexto ?? setTextoInterno;
  const [consulta, setConsulta] = useState("");
  const [mas, setMas] = useState<ResumenDecision[]>([]);
  const [siguiente, setSiguiente] = useState<number | null | undefined>(undefined);
  const [pidiendo, setPidiendo] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const espera = setTimeout(() => setConsulta(valor.trim()), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [valor]);
  useEffect(() => { if (buscar) caja.current?.querySelector("input")?.focus(); }, [buscar]);

  const todas = useCarga<ListaDecisiones>(consulta ? null : `/v1/decisiones?limite=${PAGINA}`);
  const halladas = useCarga<{ items: ResumenDecision[] }>(consulta ? `/v1/diario?q=${encodeURIComponent(consulta)}` : null);
  const carga = consulta ? halladas : todas;
  const pendiente = valor.trim() !== consulta || carga.estado === "cargando";
  const items = useMemo(
    () => (consulta ? halladas.datos?.items ?? [] : [...(todas.datos?.items ?? []), ...mas]),
    [consulta, halladas.datos, todas.datos, mas]);
  const proxima = siguiente === undefined ? todas.datos?.siguiente ?? null : siguiente;
  const revision = !consulta ? todas.datos?.ultima_revision ?? null : null;
  const revisionSuelta = revision && revision.decision_id === null ? revision : null;

  useEffect(() => {
    if (embebida && seleccionada === null && items.length > 0) (onAuto ?? onSeleccionar)?.(items[0].id);
    // Solo al cambiar la lista, no al elegir el dueño del panel.
  }, [items, embebida, seleccionada, onSeleccionar, onAuto]);

  const verMas = async () => {
    if (proxima === null || pidiendo) return;
    setPidiendo(true);
    try {
      const r = await getAgente<ListaDecisiones>(`/v1/decisiones?limite=${PAGINA}&antes_de=${proxima}`);
      setMas(m => [...m, ...r.items]);
      setSiguiente(r.siguiente);
    } catch { /* se puede volver a pedir */ } finally { setPidiendo(false); }
  };

  const meses = new Map<string, ResumenDecision[]>();
  items.forEach(d => meses.set(d.fecha.slice(0, 7), [...(meses.get(d.fecha.slice(0, 7)) ?? []), d]));

  const fila = (d: ResumenDecision) => {
    const titulo = tituloDecision(d.operaciones, d.tipo, t, locale);
    const hallado = consulta ? extracto(d, consulta) : "";
    const sub = hallado || subDecision(d, t, horasNYyES(d.creado, locale));
    const cuerpo = (
      <>
        <span className="pa-fecha">{fecha(d.fecha, locale)}</span>
        <span className="c">
          <b>{marcado(titulo, consulta)}</b>
          {sub && <small>{marcado(sub, consulta)}</small>}
        </span>
      </>
    );
    return (
      <li key={d.id}>
        {embebida ? (
          <button type="button" className="pa-fila linea-arriba"
            aria-current={seleccionada === d.id ? true : undefined} onClick={() => onSeleccionar?.(d.id)}>{cuerpo}</button>
        ) : (
          <Link className="pa-fila linea-arriba" href={`/admin/alpha/decisiones/${d.id}?desde=decisiones`}>{cuerpo}</Link>
        )}
      </li>
    );
  };

  const filaRevision = revisionSuelta ? (
    <li key="revision">
      {revisionSuelta.informe_id !== null ? (
        <Link className="pa-fila linea-arriba" href={`/admin/alpha/informes/${revisionSuelta.informe_id}`}>
          <span className="pa-fecha">{fecha(revisionSuelta.fecha, locale)}</span>
          <span className="c"><b>{t("pnl_agente_revision_titulo")}</b><small>{subRevision(revisionSuelta, t)}</small></span>
        </Link>
      ) : (
        <div className="pa-fila linea-arriba">
          <span className="pa-fecha">{fecha(revisionSuelta.fecha, locale)}</span>
          <span className="c"><b>{t("pnl_agente_revision_titulo")}</b><small>{subRevision(revisionSuelta, t)}</small></span>
        </div>
      )}
    </li>
  ) : null;

  const lista = (
    <>
      {pendiente ? <Esqueleto filas={5} etiqueta={t("pnl_agente_cargando")} />
        : carga.estado === "error" ? <NoDisponible error={carga.error} onReintentar={carga.recargar} />
        : items.length === 0 && !revisionSuelta ? (consulta
          ? <Vacio titulo={t("pnl_agente_dia_nada_titulo", { q: consulta })} texto={t("pnl_agente_decs_nada_texto")} />
          : <Vacio titulo={t("pnl_agente_hoy_ultima_vacio")} texto={t("pnl_agente_hoy_ultima_vacio_texto")} />)
        : (
          <div className="pnl-llega">
            {filaRevision && <ul className="pa-filas">{filaRevision}</ul>}
            {[...meses].map(([mes, ds]) => (
              <div key={mes}>
                <h2 className="pa-mes">{new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${mes}-01T00:00:00Z`))}</h2>
                <ul className="pa-filas">{ds.map(fila)}</ul>
              </div>
            ))}
            {!consulta && proxima !== null && (
              <ul className="pa-filas"><li><button type="button" className="pa-fila" onClick={verMas} disabled={pidiendo}><span className="c"><b>{t("pnl_agente_decs_mas")}</b></span></button></li></ul>
            )}
            {(items.length > 0 || consulta) && (
              <p className="pnl-pie-grupo">
                {consulta ? t("pnl_agente_decs_pie_q", { n: items.length, q: consulta }) : t("pnl_agente_decs_pie", { n: items.length })}
              </p>
            )}
          </div>
        )}
    </>
  );

  if (embebida) return <div>{lista}</div>;
  return (
    <Pagina atras="/admin/alpha">
      <div ref={caja}>
        <Buscador valor={valor} onCambio={cambiarTexto} etiqueta={t("pnl_agente_decs_buscar")} />
      </div>
      {lista}
    </Pagina>
  );
}
