"use client";

// «¿Por qué no está…?»: el dueño busca una empresa y ve regla a regla por qué no entra.

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { localeTag, normalizeLocale } from "@/i18n/locale";
import { subPuesto, vistaPorQue, type Frase } from "@vennett/liga-dominio";
import { buscarUniverso, porQue, type EmpresaBusqueda, type PorQue } from "@/lib/liga/api";

type Props = {
  id: string;
  /** Peso actual de cada empresa de la cartera. */
  pesos: Map<string, number>;
  nombres: Map<string, string>;
};

export function PorQueFicha({ id, pesos, nombres }: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [texto, setTexto] = useState("");
  const [lista, setLista] = useState<{ q: string; r: EmpresaBusqueda[] | string } | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const [dato, setDato] = useState<PorQue | string | null>(null);
  const [abiertas, setAbiertas] = useState(false);
  const pedido = useRef(0);
  const q = texto.trim();

  useEffect(() => {
    if (!q || elegida) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      void buscarUniverso(q, ctrl.signal)
        .then((r) => {
          if (!ctrl.signal.aborted) setLista({ q, r: typeof r === "string" ? r : r.slice(0, 4) });
        })
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, elegida]);

  function escribir(valor: string) {
    pedido.current += 1;
    setTexto(valor);
    setElegida(null);
    setDato(null);
    setAbiertas(false);
  }

  async function elegir(emp: EmpresaBusqueda) {
    const turno = ++pedido.current;
    setElegida(emp.ticker);
    setTexto(emp.corto ?? emp.nombre ?? emp.ticker);
    const r = await porQue(id, emp.ticker);
    if (turno === pedido.current) setDato(r);
  }

  const frase = (f: Frase) => ("clave" in f ? t(f.clave, f.valores) : f.texto);
  const dos = new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const peso = (v: number) => `${dos.format(v)}\u00A0%`;

  const esqueleto = (
    <div className="fi-emp-fila" aria-busy="true">
      <div className="fi-emp-izq">
        <span className="fi-esq" style={{ width: "48%", height: 17 }} />
        <span className="fi-esq" style={{ width: 90, height: 13, marginTop: 7 }} />
      </div>
      <span className="fi-esq" style={{ width: 70, height: 34, borderRadius: 9 }} />
    </div>
  );

  function resultado(d: PorQue) {
    const mio = pesos.get(d.ticker) ?? null;
    const vista = vistaPorQue(d, mio, locale, pesos.size > 0);
    const pildora = vista.pildora === "fuera" ? t("app_porque_fuera")
      : "peso" in vista.pildora ? peso(vista.pildora.peso)
        : locale === "en" ? `#${vista.pildora.puesto}` : `${vista.pildora.puesto}.ª`;
    const u = mio == null && d.estado === "corte" ? d.ultima : null;
    const cumplidas = d.reglas.filter((r) => r.cumple).length;
    const fecha = new Intl.DateTimeFormat(localeTag(locale), { day: "numeric", month: "short", timeZone: "UTC" })
      .format(new Date(d.dia)).replace(".", "");
    return (
      <>
        {u && (
          <>
            <div className="fi-emp-fila fi-pq-ultima">
              <div className="fi-emp-izq">
                <b>{nombres.get(u.ticker) ?? u.nombre}</b>
                <small>{frase(subPuesto(u.puesto, u.nota, locale))}</small>
              </div>
              <span className="lv-pildora num">{peso(Number(u.peso))}</span>
            </div>
            <div className="fi-pq-corte">{t("app_porque_corte")}</div>
          </>
        )}
        <div className="fi-emp-fila">
          <div className="fi-emp-izq">
            <b>{d.nombre}</b>
            <small>{frase(vista.sub)}</small>
          </div>
          <span className={`lv-pildora num${vista.pildora === "fuera" ? " fi-pq-fuera" : ""}`}>{pildora}</span>
        </div>
        {d.reglas.length > 0 && (
          <div className="fi-pq-barra" role="img"
            aria-label={t("app_porque_barra", { ok: cumplidas, total: d.reglas.length })}>
            {d.reglas.map((r, i) => <i key={i} className={r.cumple ? undefined : "x"} />)}
          </div>
        )}
        <div className="fi-pq-linea">
          <span>{frase(vista.linea)}</span>
          {d.reglas.length > 0 && (
            <button type="button" aria-expanded={abiertas} onClick={() => setAbiertas(!abiertas)}>
              {t(abiertas ? "app_porque_ocultar" : "app_porque_ver")}
            </button>
          )}
        </div>
        {abiertas && (
          <ul className="fi-lista-plana">
            {d.reglas.map((r, i) => (
              <li key={i} className={`fi-pq-regla sep${r.cumple ? "" : " no"}`}>
                <span>{r.detalle}</span>
                <b>{r.cumple ? t("app_porque_si") : r.motivo}</b>
              </li>
            ))}
          </ul>
        )}
        <p className="fi-pq-fecha">{t("app_porque_fecha", { fecha })}</p>
      </>
    );
  }

  const vigente = lista && lista.q === q ? lista.r : null;
  let cuerpo: React.ReactNode = null;
  if (elegida) {
    cuerpo = dato == null ? esqueleto
      : typeof dato === "string" ? <p className="fi-pq-vacio" role="alert">{dato}</p> : resultado(dato);
  } else if (q) {
    cuerpo = vigente == null ? esqueleto
      : typeof vigente === "string" ? <p className="fi-pq-vacio" role="alert">{vigente}</p>
        : vigente.length === 0 ? <p className="fi-pq-vacio">{t("app_porque_sin_resultados")}</p>
          : (
            <ul className="fi-lista-plana">
              {vigente.map((e, i) => (
                <li className={`fi-emp-fila${i > 0 ? " sep" : ""}`} key={e.ticker}>
                  <button type="button" className="fi-emp-abre" onClick={() => void elegir(e)}>
                    <b>{e.corto ?? e.nombre ?? e.ticker}</b>
                    <small>{e.ticker}</small>
                  </button>
                </li>
              ))}
            </ul>
          );
  }

  return (
    <section className="fi-pq">
      <div className="fi-pq-campo">
        <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4 4" />
        </svg>
        <input type="search" value={texto} maxLength={60} autoComplete="off"
          placeholder={t("app_porque_buscar")} aria-label={t("app_porque_buscar")}
          onChange={(e) => escribir(e.target.value)} />
        {texto && (
          <button type="button" aria-label={t("app_porque_borrar")} onClick={() => escribir("")}>×</button>
        )}
      </div>
      {cuerpo && <div className="fi-pq-res" aria-live="polite">{cuerpo}</div>}
    </section>
  );
}
