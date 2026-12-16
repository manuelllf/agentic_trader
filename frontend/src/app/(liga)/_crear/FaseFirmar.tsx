"use client";

import { useState, type Ref } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import type { Catalogo, PreviewSeleccion } from "@/lib/liga/api";
import { Escudo, PALETA, escudoAleatorio, luminancia, type EscudoValor } from "../_ui/Escudo";
import { Hoja } from "../_ui/Hoja";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { TextoEstrategia } from "./TextoEstrategia";
import type { EstadoEstudio } from "./estado";
import { enLista, porcentajeSimple } from "./frase";

const FORMAS: { valor: EscudoValor["forma"]; etiqueta: string }[] = [
  { valor: "circulo", etiqueta: "builder_shape_circle" },
  { valor: "escudo", etiqueta: "builder_shape_shield" },
  { valor: "hexagono", etiqueta: "builder_shape_hexagon" },
];

const DIBUJOS: { valor: EscudoValor["dibujo"]; etiqueta: string }[] = [
  { valor: "liso", etiqueta: "builder_pattern_solid" },
  { valor: "mitades", etiqueta: "builder_pattern_halves" },
  { valor: "diagonal", etiqueta: "builder_pattern_diagonal" },
  { valor: "franja", etiqueta: "builder_pattern_stripe" },
];

type Props = {
  estado: EstadoEstudio;
  catalogo: Catalogo;
  previa: PreviewSeleccion | null;
  nombres: Record<string, string>;
  errorNombre: boolean;
  editando: boolean;
  ocupado: boolean;
  faltaDeclarar: boolean;
  nombreRef?: Ref<HTMLInputElement>;
  alCambiar: (cambios: Partial<EstadoEstudio>) => void;
  alLimpiarErrorNombre: () => void;
  alFirmar: () => void;
  alGuardarLista?: () => void;
};

/** Pantalla final «Nombre y visibilidad»: escudo, nombre, manifiesto, embudo y visibilidad. */
export function FaseFirmar({
  estado,
  catalogo,
  previa,
  nombres,
  errorNombre,
  editando,
  ocupado,
  faltaDeclarar,
  nombreRef,
  alCambiar,
  alLimpiarErrorNombre,
  alFirmar,
  alGuardarLista,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  // Con miles también en español (5.692), como en el resto de la web.
  const conMiles = (n: number) => new Intl.NumberFormat(locale === "es" ? "es-ES" : "en-US", { useGrouping: true }).format(n);
  const [editandoEscudo, setEditandoEscudo] = useState(false);

  const elegidas = previa?.elegidas ?? [];
  const total = previa?.evaluadas ?? 0;
  const cumplen = previa?.cumplen_reglas ?? 0;
  const listaNombres = enLista(
    elegidas.map((e) => e.corto ?? e.nombre ?? e.ticker),
    locale,
  );

  const bloqueResumen = (
    <>
      <div className="cr-firmar-manif">
        <TextoEstrategia
          reglas={estado.reglas}
          catalogo={catalogo.reglas}
          sectores={catalogo.sectores}
          nombres={nombres}
          pesos={estado.pesos}
          nEmpresas={estado.n_empresas}
          reparto={estado.reparto}
          maxPorSector={estado.max_por_sector}
          cadaDia1={estado.cadaDia1}
          tamano="normal"
        />
      </div>

      {total > 0 && (
        <p className="cr-firmar-embudo">
          {elegidas.length > 0
            ? t.rich("app_crear_embudo_frase", {
                b: (x) => <b>{x}</b>,
                total: conMiles(total),
                cumplen: conMiles(cumplen),
                entran: elegidas.length,
                lista: listaNombres,
              })
            : t.rich("app_crear_embudo_sin_lista", {
                b: (x) => <b>{x}</b>,
                total: conMiles(total),
                cumplen: conMiles(cumplen),
                entran: 0,
              })}
        </p>
      )}
    </>
  );

  return (
    <div className="cr-firmar-rejilla">
      <div className="cr-firmar-col">
        <div className="cr-firmar-escudo">
          <button
            type="button"
            className="cr-firmar-escudo-btn"
            aria-label={t("app_crear_editar_escudo")}
            onClick={() => setEditandoEscudo(true)}
          >
            <Escudo valor={estado.escudo} etiqueta={estado.nombre || t("builder_crest_preview")} tamano={116} />
            <span className="cr-enlace cr-accion-texto">{t("app_crear_editar_escudo")}</span>
          </button>
        </div>

        <div className="cr-firmar-nombre-caja">
          <input
            ref={nombreRef}
            type="text"
            className={`cr-firmar-nombre${errorNombre ? " error" : ""}`}
            value={estado.nombre}
            maxLength={28}
            autoComplete="off"
            placeholder={t("app_crear_ponle_nombre")}
            aria-label={t("builder_revisar_nombre")}
            aria-invalid={errorNombre || undefined}
            onChange={(e) => {
              const nombre = e.target.value;
              alCambiar({ nombre });
              if (nombre.trim()) alLimpiarErrorNombre();
            }}
          />
          {errorNombre && (
            <p role="alert" className="cr-firmar-error-centro">
              {t("app_crear_falta_nombre")}
            </p>
          )}
        </div>

        <div className="cr-firmar-resumen-movil">{bloqueResumen}</div>

        <section className="cr-firmar-vis" aria-label={t("app_crear_quien_la_ve")}>
          <h2 className="cr-h2">{t("app_crear_quien_la_ve")}</h2>
          <div role="radiogroup" aria-label={t("app_crear_quien_la_ve")} className="cr-firmar-radios">
            {(["privada", "publicada"] as const).map((v) => {
              const activa = estado.visibilidad === v;
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={activa}
                  className="cr-firmar-radio-fila"
                  onClick={() => alCambiar({ visibilidad: v, ...(v === "privada" ? { declara: null } : {}) })}
                >
                  <span className="cr-firmar-radio-texto">
                    <b>{t(v === "privada" ? "app_crear_solo_resultado" : "app_crear_publicada")}</b>
                    <small>{t(v === "privada" ? "app_crear_solo_resultado_d" : "app_crear_publicada_d")}</small>
                  </span>
                  <span className={`cr-radio-circulo${activa ? " activa" : ""}`} aria-hidden="true" />
                </button>
              );
            })}
          </div>

          {estado.visibilidad === "publicada" && (
            <div className="cr-firmar-declara">
              <p className="cr-firmar-decl-titulo">{t("app_crear_tienes_acciones")}</p>
              <SegmentoLiga
                className="cr-seg-estudio"
                etiquetaGrupo={t("app_crear_tienes_acciones")}
                valor={estado.declara}
                opciones={[
                  { valor: "si" as const, etiqueta: t("builder_yes") },
                  { valor: "no" as const, etiqueta: t("builder_no") },
                ]}
                onChange={(declara) => alCambiar({ declara })}
              />
              {!estado.declara && (
                <p role="alert" className="cr-error-inline">{t("app_crear_contesta_publicar")}</p>
              )}
            </div>
          )}
        </section>

        <div className="cr-firmar-acciones-esc">
          <button
            type="button"
            className="cr-boton cr-pastilla"
            disabled={ocupado || faltaDeclarar}
            onClick={alFirmar}
          >
            {ocupado
              ? t("builder_saving")
              : t(editando ? "app_crear_guardar" : "app_crear_apuntarla")}
          </button>
          {!editando && alGuardarLista && (
            <button
              type="button"
              className="cr-boton tinte cr-pastilla"
              disabled={ocupado}
              onClick={alGuardarLista}
            >
              {t("app_crear_guardar_lista")}
            </button>
          )}
        </div>

        <p className="cr-firmar-mini">{t("app_crear_sin_historico")}</p>
      </div>

      <aside className="cr-firmar-lateral" aria-label={t("app_crear_dock_sub")}>
        <div className="cr-panel-derecho">
          {bloqueResumen}
          {elegidas.length > 0 && (
            <div className="cr-firmar-cartera">
              <h3 className="cr-firmar-subtitulo">{t("app_crear_hoy_entran")}</h3>
              <ul className="cr-hoy-lista">
                {elegidas.map((e) => (
                  <li key={e.ticker} className="cr-firmar-emp">
                    <span>{e.corto ?? e.nombre ?? e.ticker}</span>
                    <span className="num">{porcentajeSimple(e.peso, locale)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>

      <HojaEscudoEstudio
        abierta={editandoEscudo}
        valor={estado.escudo}
        alCambiar={(escudo) => alCambiar({ escudo })}
        alCerrar={() => setEditandoEscudo(false)}
      />
    </div>
  );
}

function HojaEscudoEstudio({
  abierta,
  valor,
  alCambiar,
  alCerrar,
}: {
  abierta: boolean;
  valor: EscudoValor;
  alCambiar: (v: EscudoValor) => void;
  alCerrar: () => void;
}) {
  const t = useTranslations();

  function muestras(campo: "color1" | "color2") {
    return (
      <div className="cr-muestras">
        {PALETA.map((c) => (
          <button
            type="button"
            key={c}
            className="cr-muestra"
            style={{ background: c }}
            aria-pressed={valor[campo] === c}
            aria-label={t("builder_color", { color: c })}
            onClick={() => {
              if (campo === "color1") {
                alCambiar({ ...valor, color1: c, color2: valor.dibujo === "liso" ? c : valor.color2 });
              } else {
                alCambiar({ ...valor, color2: c });
              }
            }}
          />
        ))}
      </div>
    );
  }

  return (
    <Hoja abierta={abierta} titulo={t("app_crear_editar_escudo")} accion={t("app_crear_listo")} onCerrar={alCerrar}>
      <div className="cr-hoja-pad cr-escudo-hoja">
        <div className="cr-identidad">
          <Escudo valor={valor} etiqueta={t("builder_crest_preview")} tamano={104} />
          <button type="button" className="cr-enlace cr-accion-texto" onClick={() => alCambiar(escudoAleatorio())}>
            {t("builder_random_crest")}
          </button>
        </div>

        <div className="cr-escudo-campo">
          <span className="cr-escudo-lbl">{t("builder_shape")}</span>
          <SegmentoLiga
            className="cr-seg-estudio"
            etiquetaGrupo={t("builder_shape")}
            valor={valor.forma}
            opciones={FORMAS.map((f) => ({ valor: f.valor, etiqueta: t(f.etiqueta) }))}
            onChange={(forma) => alCambiar({ ...valor, forma })}
          />
        </div>

        <div className="cr-escudo-campo">
          <span className="cr-escudo-lbl">{t("builder_pattern")}</span>
          <SegmentoLiga
            className="cr-seg-estudio"
            etiquetaGrupo={t("builder_pattern")}
            valor={valor.dibujo}
            opciones={DIBUJOS.map((d) => ({ valor: d.valor, etiqueta: t(d.etiqueta) }))}
            onChange={(dibujo) => alCambiar({ ...valor, dibujo, color2: dibujo === "liso" ? valor.color1 : valor.color2 })}
          />
        </div>

        <div className="cr-escudo-campo">
          <span className="cr-escudo-lbl">{t("builder_primary_color")}</span>
          {muestras("color1")}
        </div>

        {valor.dibujo !== "liso" && (
          <div className="cr-escudo-campo">
            <span className="cr-escudo-lbl">{t("builder_secondary_color")}</span>
            {muestras("color2")}
          </div>
        )}

        <div className="cr-escudo-campo">
          <label htmlFor="cr-escudo-ini" className="cr-escudo-lbl">{t("builder_iniciales")}</label>
          <input
            id="cr-escudo-ini"
            className="cr-busca-campo cr-ini-input"
            maxLength={2}
            autoComplete="off"
            placeholder="AB"
            value={valor.iniciales ?? ""}
            onChange={(e) => alCambiar({
              ...valor,
              iniciales: e.target.value.toUpperCase().replace(/[^A-ZÑ0-9]/g, "").slice(0, 2),
            })}
          />
          <p className="cr-mini">
            {t(luminancia(valor.color1) > 0.4 ? "builder_iniciales_tinta_oscura" : "builder_iniciales_tinta_clara")}
          </p>
        </div>
      </div>
    </Hoja>
  );
}
