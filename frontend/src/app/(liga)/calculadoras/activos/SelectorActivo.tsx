"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Locale } from "@/i18n/locale";
import { formatearFechaLarga, type ItemCatalogoActivos, type TraductorActivos } from "@/lib/liga/activos";

export interface SelectorActivoProps {
  activos: readonly ItemCatalogoActivos[];
  valor: string;
  onChange: (ticker: string) => void;
  idioma: Locale;
  t: TraductorActivos;
}

export function SelectorActivo({ activos, valor, onChange, idioma, t }: SelectorActivoProps) {
  const id = useId();
  const contenedor = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const buscador = useRef<HTMLInputElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [resaltada, setResaltada] = useState(0);

  const activoActual = useMemo(
    () => activos.find((a) => a.ticker === valor) ?? activos[0] ?? null,
    [activos, valor],
  );

  const filtrados = useMemo(() => {
    const q = filtro.trim().toLowerCase();
    if (!q) return activos;
    return activos.filter(
      (a) => a.ticker.toLowerCase().includes(q) || a.nombre.toLowerCase().includes(q),
    );
  }, [activos, filtro]);

  const indiceSeguro = filtrados.length > 0 ? Math.min(resaltada, filtrados.length - 1) : 0;

  const abrir = () => {
    setFiltro("");
    setResaltada(Math.max(0, activos.findIndex((a) => a.ticker === valor)));
    setAbierto(true);
  };

  const cerrar = (devolverFoco = true) => {
    setAbierto(false);
    setFiltro("");
    if (devolverFoco) boton.current?.focus();
  };

  const elegir = (item: ItemCatalogoActivos) => {
    onChange(item.ticker);
    cerrar(true);
  };

  // Con 101 opciones y la lista acotada en alto, la resaltada con teclado debe quedar a la vista.
  useEffect(() => {
    if (abierto) document.getElementById(`${id}-opcion-${indiceSeguro}`)?.scrollIntoView?.({ block: "nearest" });
  }, [abierto, indiceSeguro, id]);

  useEffect(() => {
    if (!abierto) return;
    buscador.current?.focus();
    const fuera = (ev: PointerEvent) => {
      if (ev.target instanceof Node && !contenedor.current?.contains(ev.target)) {
        setAbierto(false);
        setFiltro("");
      }
    };
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, [abierto]);

  const teclaEnBoton = (ev: KeyboardEvent<HTMLButtonElement>) => {
    if (!abierto && ["ArrowDown", "ArrowUp", "Enter", " "].includes(ev.key)) {
      ev.preventDefault();
      abrir();
    } else if (abierto && ev.key === "Escape") {
      ev.preventDefault();
      cerrar(true);
    }
  };

  const teclaEnFiltro = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      cerrar(true);
    } else if (ev.key === "Tab") {
      cerrar(false);
    } else if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setResaltada((i) => Math.min(filtrados.length - 1, i + 1));
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setResaltada((i) => Math.max(0, i - 1));
    } else if (ev.key === "Home") {
      ev.preventDefault();
      setResaltada(0);
    } else if (ev.key === "End") {
      ev.preventDefault();
      setResaltada(Math.max(0, filtrados.length - 1));
    } else if (ev.key === "Enter" && filtrados[indiceSeguro]) {
      ev.preventDefault();
      elegir(filtrados[indiceSeguro]);
    }
  };

  const notaId = `${id}-nota`;
  const notaDesde =
    activoActual?.primer_dia
      ? t("activos_datos_desde", {
          activo: activoActual.ticker,
          fecha: formatearFechaLarga(activoActual.primer_dia, idioma),
        })
      : "";

  return (
    <div className="calc-campo">
      <label id={`${id}-etiqueta`} htmlFor={`${id}-boton`}>
        {t("activos_campo_empresa")}
      </label>
      <div ref={contenedor} className="act-selector">
        <button
          ref={boton}
          id={`${id}-boton`}
          type="button"
          className="act-combo-btn"
          aria-haspopup="listbox"
          aria-expanded={abierto}
          aria-controls={abierto ? `${id}-lista` : undefined}
          aria-labelledby={`${id}-etiqueta ${id}-boton`}
          aria-describedby={notaDesde ? notaId : undefined}
          onClick={() => (abierto ? cerrar(true) : abrir())}
          onKeyDown={teclaEnBoton}
        >
          <span className="act-combo-valor">
            {activoActual ? (
              <>
                <span className="act-ticker">{activoActual.ticker}</span>
                <span className="act-nombre">{activoActual.nombre}</span>
              </>
            ) : null}
          </span>
          <svg className="act-combo-flecha" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
            <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {abierto ? (
          <div className="act-combo-panel">
            <div className="act-combo-buscar-wrap">
              <input
                ref={buscador}
                type="text"
                className="act-combo-buscar"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-haspopup="listbox"
                value={filtro}
                onChange={(e) => {
                  setFiltro(e.target.value);
                  setResaltada(0);
                }}
                onKeyDown={teclaEnFiltro}
                placeholder={t("activos_buscar_placeholder")}
                aria-label={t("activos_buscar_aria")}
                aria-controls={`${id}-lista`}
                aria-activedescendant={filtrados[indiceSeguro] ? `${id}-opcion-${indiceSeguro}` : undefined}
                autoComplete="off"
              />
            </div>

            {filtrados.length > 0 ? (
              <ul id={`${id}-lista`} role="listbox" className="act-combo-lista" aria-labelledby={`${id}-etiqueta`}>
                {filtrados.map((item, idx) => {
                  const sel = item.ticker === valor;
                  return (
                    <li
                      key={item.ticker}
                      id={`${id}-opcion-${idx}`}
                      role="option"
                      aria-selected={sel}
                      className={`act-combo-opcion${idx === indiceSeguro ? " resaltada" : ""}`}
                      onPointerDown={(ev) => ev.preventDefault()}
                      onMouseEnter={() => setResaltada(idx)}
                      onClick={() => elegir(item)}
                    >
                      <span className="act-combo-valor">
                        <span className="act-ticker">{item.ticker}</span>
                        <span className="act-nombre">{item.nombre}</span>
                      </span>
                      {sel ? (
                        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                          <path d="m3 8 3 3 7-7" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="act-combo-vacio">{t("activos_sin_resultados")}</p>
            )}
          </div>
        ) : null}
      </div>
      {notaDesde ? (
        <p id={notaId} className="act-nota-campo">
          {notaDesde}
        </p>
      ) : null}
    </div>
  );
}
