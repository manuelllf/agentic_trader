"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { Ficha } from "@/lib/liga/api";
import { Hoja } from "../../_ui/Hoja";
import { Marca } from "../../_ui/Marca";
import { SegmentoLiga } from "../../liga/SegmentoLiga";
import { coordenadasGrafica, nombreArchivoTarjeta, renderizarTarjetaPng } from "./dibujarTarjeta";
import {
  extraerDatosTarjeta,
  modosDisponibles,
  type DatosTarjeta,
  type ModoTarjeta,
  type TemaTarjeta,
} from "./tarjetaDatos";

export function TarjetaResultado({ datos, tema }: { datos: DatosTarjeta; tema: TemaTarjeta }) {
  const conGrafica = datos.puntos.length >= 2;
  const { est, sp, yCero } = useMemo(
    () => (conGrafica ? coordenadasGrafica(datos.puntos, 280, 96) : { est: [], sp: [], yCero: 48 }),
    [conGrafica, datos.puntos],
  );
  const puntosEst = est.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
  const puntosSp = sp.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ");
  const ultimoEst = est[est.length - 1];

  const estiloMarca: CSSProperties = {
    ["--accent" as string]: tema === "petrol" ? "#8FE3D6" : "#0B6E68",
  };

  return (
    <article className={`fi-tarj ${tema}${conGrafica ? "" : " sin-graf"}`} aria-label={datos.nombre}>
      <div className="fi-tarj-top">
        <span className="fi-tarj-marca" style={estiloMarca}>
          <Marca />
        </span>
        <span className="fi-tarj-periodo">{datos.periodo}</span>
      </div>

      <div className="fi-tarj-cab">
        <p className="fi-tarj-nombre">{datos.nombre}</p>
        <div className="fi-tarj-hero">
          <span className={`fi-tarj-num${datos.principal < 0 ? " neg" : ""}`}>{datos.principalTexto}</span>
          {datos.diffTexto && datos.diffSub && (
            <div className={`fi-tarj-delta${(datos.diff ?? 0) >= 0 ? " pos" : ""}`}>
              <b>{datos.diffTexto}</b>
              <span>{datos.diffSub}</span>
            </div>
          )}
        </div>
      </div>

      {conGrafica && (
        <div>
          <div className="fi-tarj-graf">
            <svg viewBox="0 0 280 96" preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" y1={yCero} x2="280" y2={yCero} className="fi-tarj-base" strokeDasharray="3 4" strokeWidth="1" />
              <polyline
                fill="none"
                className="fi-tarj-sp"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={puntosSp}
              />
              <polyline
                fill="none"
                className="fi-tarj-mia"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={puntosEst}
              />
              {ultimoEst && <circle cx={ultimoEst.x} cy={ultimoEst.y} r="3.5" className="fi-tarj-punto" />}
            </svg>
          </div>
          <div className="fi-tarj-ley">
            <span className="mia">{datos.etiquetaCartera} {datos.principalTexto}</span>
            {datos.spTexto && <span>S&amp;P 500 {datos.spTexto}</span>}
          </div>
        </div>
      )}

      <div className="fi-tarj-stats">
        {datos.stats.map((st, idx) => (
          <div className="fi-tarj-stat" key={`${st.etiqueta}-${idx}`}>
            <small>{st.etiqueta}</small>
            <b>{st.valor}</b>
          </div>
        ))}
      </div>

      <div className="fi-tarj-pie">
        <span className="fi-tarj-tickers">{datos.tickers}</span>
        <span className="fi-tarj-dom">{datos.dominio}</span>
      </div>
    </article>
  );
}

export function HojaCompartir({
  ficha,
  abierta,
  onCerrar,
}: {
  ficha: Ficha;
  abierta: boolean;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const modos = useMemo(() => modosDisponibles(ficha), [ficha]);

  const [tema, setTema] = useState<TemaTarjeta>("petrol");
  const [modoElegido, setModoElegido] = useState<ModoTarjeta>(modos[0] ?? "semana");
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const modoActivo: ModoTarjeta = modos.includes(modoElegido) ? modoElegido : (modos[0] ?? "semana");
  const datos = useMemo(
    () => extraerDatosTarjeta(ficha, modoActivo, locale, t),
    [ficha, modoActivo, locale, t],
  );

  async function alDescargar() {
    if (!datos || exportando) return;
    setExportando(true);
    setError(null);
    try {
      const blob = await renderizarTarjetaPng(datos, tema);
      if (!blob) {
        setError(t("ficha_compartir_error"));
        return;
      }
      const archivo = nombreArchivoTarjeta(ficha.nombre);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = archivo;
      document.body.appendChild(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(t("ficha_compartir_error"));
    } finally {
      setExportando(false);
    }
  }

  async function alCompartirNativo() {
    if (!datos || exportando) return;
    setExportando(true);
    setError(null);
    try {
      const blob = await renderizarTarjetaPng(datos, tema);
      if (!blob) {
        setError(t("ficha_compartir_error"));
        return;
      }
      const archivo = new File([blob], nombreArchivoTarjeta(ficha.nombre), { type: "image/png" });
      if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [archivo] })) {
        await navigator.share({
          files: [archivo],
          title: `${ficha.nombre} · Vennett`,
        });
      } else {
        await alDescargar();
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setError(t("ficha_compartir_error"));
      }
    } finally {
      setExportando(false);
    }
  }

  const soportaCompartirArchivo = typeof navigator !== "undefined"
    && typeof navigator.share === "function"
    && typeof navigator.canShare === "function";

  return (
    <Hoja
      abierta={abierta}
      titulo={t("ficha_compartir_titulo")}
      cancelar={t("common_cerrar")}
      accion={t("common_listo")}
      onCerrar={onCerrar}
    >
      <div className="fi-hoja-pad fi-compartir-hoja">
        {datos && <TarjetaResultado datos={datos} tema={tema} />}

        <div className="fi-compartir-controles">
          <SegmentoLiga
            etiquetaGrupo={t("ficha_compartir_tema")}
            valor={tema}
            onChange={setTema}
            className="fi-seg-peq"
            opciones={[
              { valor: "petrol", etiqueta: t("ficha_compartir_petroleo") },
              { valor: "paper", etiqueta: t("ficha_compartir_claro") },
            ]}
          />
          {modos.length > 1 && (
            <SegmentoLiga
              etiquetaGrupo={t("ficha_compartir_periodo")}
              valor={modoActivo}
              onChange={setModoElegido}
              className="fi-seg-peq"
              opciones={[
                { valor: "semana", etiqueta: t("ficha_compartir_semana") },
                { valor: "temporada", etiqueta: t("ficha_compartir_temporada") },
              ]}
            />
          )}
        </div>

        <div className="fi-compartir-acciones">
          <button type="button" className="fi-boton" disabled={!datos || exportando} onClick={alDescargar}>
            {exportando ? t("ficha_compartir_generando") : t("ficha_compartir_descargar")}
          </button>
          {soportaCompartirArchivo && (
            <button type="button" className="fi-boton tintado" disabled={!datos || exportando} onClick={alCompartirNativo}>
              {t("ficha_compartir_enviar")}
            </button>
          )}
        </div>
        {error && <p className="fi-aviso" role="alert">{error}</p>}
      </div>
    </Hoja>
  );
}
