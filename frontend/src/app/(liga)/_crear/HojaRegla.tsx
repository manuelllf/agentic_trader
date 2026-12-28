"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale, type Locale } from "@/i18n/locale";
import type { Catalogo, Mercado, ParametroRegla, PreviewSeleccion, ReglaCatalogo, ReglaElegida } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { extremos, posicionHistograma } from "./cartera";
import { dineroMillones } from "./frase";
import { Deslizador } from "./piezas";
import { MAXIMOS, PORCENTAJES, cifra, valorRegla } from "./reglaTexto";

const BANDAS = [
  { clave: "pequenas", desde: 300, hasta: 2000 },
  { clave: "medianas", desde: 2000, hasta: 10000 },
  { clave: "grandes", desde: 10000, hasta: 5000000 },
] as const;

type Props = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  previa: PreviewSeleccion | null;
  reglas: ReglaElegida[];
  indice: number | null;
  nombres: Record<string, string>;
  alCerrar: () => void;
  alCambiarReglas: (reglas: ReglaElegida[], texto?: string) => void;
  alAvisar: (texto: string) => void;
};

/** Hoja de ajuste de una regla: valor, impacto, histograma, controles y «Quitar regla». */
export function HojaRegla({
  catalogo,
  mercado,
  previa,
  reglas,
  indice,
  nombres,
  alCerrar,
  alCambiarReglas,
  alAvisar,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";

  const regla = indice !== null ? reglas[indice] : undefined;
  const def = regla ? catalogo.reglas.find((c) => c.clave === regla.clave) : undefined;
  const abierta = Boolean(regla && def);

  function cambiar(params: Record<string, unknown>) {
    if (indice === null) return;
    alCambiarReglas(reglas.map((x, i) => (i === indice ? { ...x, params: { ...x.params, ...params } } : x)));
  }

  function quitar() {
    if (indice === null) return;
    alCambiarReglas(reglas.filter((_, i) => i !== indice), t("app_crear_regla_borrada"));
    alCerrar();
  }

  const stats = regla ? mercado?.reglas?.[regla.clave] : undefined;
  const impacto = regla ? previa?.por_regla?.find((p) => p.clave === regla.clave) : undefined;
  const esTamano = def?.clave === "tamano" || def?.forma === "tamano";
  const esListaEmpresas = def?.forma === "lista" || def?.forma === "empresas" || Array.isArray(regla?.params.empresas);
  const esSectores = def?.forma === "sectores" || def?.parametros[0]?.tipo === "sectores";

  const textoAyuda = def?.ayuda
    ? def.ayuda
    : regla
      ? `${t(`builder_regla_${regla.clave}_mide`)} ${t(`builder_regla_${regla.clave}_calculo`)}`
      : "";

  return (
    <Hoja abierta={abierta} titulo={def?.titulo ?? ""} cancelar={t("app_crear_cancelar")} accion={t("app_crear_listo")} onCerrar={alCerrar}>
      {regla && def && (
        <div className="cr-hoja-pad cr-hoja-regla">
          <div className="cr-hoja-regla-cab">
            <p className="cr-hoja-regla-valor num">
              {valorRegla(def, regla, catalogo.sectores, t, locale)}
            </p>
            {impacto && (
              <p className="cr-hoja-regla-sub">
                {t("app_crear_impacto", { sola: cifra(impacto.sola, locale), sin: cifra(impacto.sin_ella, locale) })}
              </p>
            )}
          </div>

          {!esSectores && !esListaEmpresas && def.parametros.length > 0 && stats && stats.histograma.length > 0 && (
            <HistogramaBarras barras={stats.histograma} rango={rangoHistograma(regla, def)} />
          )}

          {esTamano ? (
            <ControlesTamano regla={regla} def={def} locale={locale} cambiar={cambiar} />
          ) : esListaEmpresas ? (
            <ControlesEmpresas
              regla={regla}
              def={def}
              nombres={nombres}
              cambiar={cambiar}
              alUltimo={() => alAvisar(t("app_crear_deja_al_menos_una"))}
            />
          ) : esSectores ? (
            <ControlesSectores regla={regla} def={def} sectores={catalogo.sectores} cambiar={cambiar} />
          ) : (
            def.parametros.map((p) => (
              <ControlNumero key={p.nombre} p={p} regla={regla} def={def} locale={locale} cambiar={cambiar} />
            ))
          )}

          <div className="cr-hoja-regla-ayuda">
            <p>
              <b>{t("builder_regla_que_mide")}. </b>
              {textoAyuda}
            </p>
            {stats && stats.cobertura < 100 && (
              <p className="cr-hoja-regla-sub">
                {t("builder_reglas_cobertura", { count: stats.cobertura })}
              </p>
            )}
          </div>

          <button type="button" className="cr-btn-quitar" onClick={quitar}>
            {t("builder_regla_quitar")}
          </button>
        </div>
      )}
    </Hoja>
  );
}

function ControlesTamano({
  regla,
  def,
  locale,
  cambiar,
}: {
  regla: ReglaElegida;
  def: ReglaCatalogo;
  locale: Locale;
  cambiar: (p: Record<string, unknown>) => void;
}) {
  const t = useTranslations();
  const bandaActual = BANDAS.find(
    (b) => Number(regla.params.desde) === b.desde && Number(regla.params.hasta) === b.hasta,
  )?.clave ?? null;

  return (
    <div className="cr-ctrl-bloque">
      <SegmentoLiga
        className="cr-seg-estudio"
        etiquetaGrupo={def.titulo}
        valor={bandaActual}
        opciones={BANDAS.map((b) => ({ valor: b.clave, etiqueta: t(`builder_banda_${b.clave}`) }))}
        onChange={(v) => {
          const banda = BANDAS.find((b) => b.clave === v);
          if (banda) cambiar({ desde: banda.desde, hasta: banda.hasta });
        }}
      />
      {def.parametros.map((p) => {
        const valores = p.valores ?? [];
        const actual = Number(regla.params[p.nombre] ?? p.defecto);
        const tope = p.nombre === "hasta" && actual >= (valores.at(-1) ?? 5000000);
        return (
          <div key={p.nombre} className="cr-ctrl-slider">
            <div className="cr-ctrl-entre">
              <span className="cr-ctrl-muted">
                {t(p.nombre === "desde" ? "builder_tamano_desde" : "builder_tamano_hasta")}
              </span>
              <span className="cr-ctrl-val num">
                {tope ? t("builder_tamano_sin_tope") : dineroMillones(actual, locale)}
              </span>
            </div>
            <Deslizador
              aria-label={p.etiqueta}
              min={0}
              max={Math.max(0, valores.length - 1)}
              valor={Math.max(0, valores.indexOf(actual))}
              onChange={(e) => {
                const v = valores[Number(e.target.value)];
                if (v === undefined) return;
                const params: Record<string, unknown> = { [p.nombre]: v };
                if (p.nombre === "desde" && v > Number(regla.params.hasta)) params.hasta = v;
                if (p.nombre === "hasta" && v < Number(regla.params.desde)) params.desde = v;
                cambiar(params);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

/** Marca de fila marcada: el check en acento de Firmar, vacío si no lo está. */
function MarcaFila({ marcada }: { marcada: boolean }) {
  return (
    <span className="cr-firmar-marca" aria-hidden="true">
      {marcada && (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
          strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 12.5l5 5L19.5 7" />
        </svg>
      )}
    </span>
  );
}

function ControlesEmpresas({
  regla,
  def,
  nombres,
  cambiar,
  alUltimo,
}: {
  regla: ReglaElegida;
  def: ReglaCatalogo;
  nombres: Record<string, string>;
  cambiar: (p: Record<string, unknown>) => void;
  alUltimo: () => void;
}) {
  const actuales = Array.isArray(regla.params.empresas) ? regla.params.empresas.map(String) : [];
  const opciones = new Map<string, string>();
  for (const e of def.empresas ?? []) opciones.set(e.ticker, e.nombre);
  for (const ticker of actuales) {
    if (!opciones.has(ticker)) opciones.set(ticker, nombres[ticker] ?? ticker);
  }
  const ordenadas = [...opciones.entries()].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <div className="cr-hoja-lista">
      {ordenadas.map(([ticker, nombre]) => {
        const marcada = actuales.includes(ticker);
        return (
          <button
            key={ticker}
            type="button"
            role="checkbox"
            aria-checked={marcada}
            className="cr-hoja-check-fila"
            onClick={() => {
              const siguiente = marcada ? actuales.filter((x) => x !== ticker) : [...actuales, ticker];
              if (siguiente.length === 0) {
                alUltimo();
                return;
              }
              cambiar({ empresas: siguiente });
            }}
          >
            <span>{nombre}</span>
            <MarcaFila marcada={marcada} />
          </button>
        );
      })}
    </div>
  );
}

function ControlesSectores({
  regla,
  def,
  sectores,
  cambiar,
}: {
  regla: ReglaElegida;
  def: ReglaCatalogo;
  sectores: Record<string, string>;
  cambiar: (p: Record<string, unknown>) => void;
}) {
  const nombreParam = def.parametros[0]?.nombre ?? "sectores";
  const actuales = Array.isArray(regla.params[nombreParam]) ? (regla.params[nombreParam] as string[]) : [];

  return (
    <div className="cr-hoja-lista">
      {Object.entries(sectores).map(([clave, etiqueta]) => {
        const marcada = actuales.includes(clave);
        return (
          <button
            key={clave}
            type="button"
            role="checkbox"
            aria-checked={marcada}
            className="cr-hoja-check-fila"
            onClick={() => cambiar({
              [nombreParam]: marcada ? actuales.filter((s) => s !== clave) : [...actuales, clave],
            })}
          >
            <span>{etiqueta}</span>
            <MarcaFila marcada={marcada} />
          </button>
        );
      })}
    </div>
  );
}

function ControlNumero({
  p,
  regla,
  def,
  locale,
  cambiar,
}: {
  p: ParametroRegla;
  regla: ReglaElegida;
  def: ReglaCatalogo;
  locale: Locale;
  cambiar: (params: Record<string, unknown>) => void;
}) {
  const { min, max } = extremos(p);
  const unidad = def.unidad ? ` ${def.unidad.trim()}` : (PORCENTAJES.has(regla.clave) ? " %" : "");

  return (
    <div className="cr-ctrl-slider">
      {p.valores ? (
        <Deslizador
          aria-label={p.etiqueta}
          min={0}
          max={Math.max(0, p.valores.length - 1)}
          valor={Math.max(0, p.valores.indexOf(Number(regla.params[p.nombre] ?? p.defecto)))}
          onChange={(e) => {
            const v = p.valores?.[Number(e.target.value)];
            if (v !== undefined) cambiar({ [p.nombre]: v });
          }}
        />
      ) : (
        <Deslizador
          aria-label={p.etiqueta}
          min={min}
          max={max}
          step={Number(p.paso ?? 1)}
          valor={Number(regla.params[p.nombre] ?? p.defecto)}
          onChange={(e) => cambiar({ [p.nombre]: Number(e.target.value) })}
        />
      )}
      <div className="cr-rango-ext">
        <span>{cifra(min, locale)}{unidad}</span>
        <span>{cifra(max, locale)}{unidad}</span>
      </div>
    </div>
  );
}

function rangoHistograma(regla: ReglaElegida, def: ReglaCatalogo): { desde: number; hasta: number } {
  if (regla.clave === "tamano" || def.forma === "tamano") {
    const pDesde = def.parametros.find((p) => p.nombre === "desde");
    const pHasta = def.parametros.find((p) => p.nombre === "hasta");
    if (!pDesde || !pHasta) return { desde: 0, hasta: 1 };
    const { min } = extremos(pDesde);
    const { max } = extremos(pHasta);
    return {
      desde: posicionHistograma(Number(regla.params.desde ?? pDesde.defecto ?? min), min, max, true),
      hasta: posicionHistograma(Number(regla.params.hasta ?? pHasta.defecto ?? max), min, max, true),
    };
  }
  const p = def.parametros[0];
  if (!p) return { desde: 0, hasta: 1 };
  const { min, max } = extremos(p);
  const pos = posicionHistograma(Number(regla.params[p.nombre] ?? p.defecto ?? min), min, max, false);
  const esTope = def.tope ?? MAXIMOS.has(regla.clave);
  return esTope ? { desde: 0, hasta: pos } : { desde: pos, hasta: 1 };
}

function HistogramaBarras({ barras, rango }: { barras: number[]; rango: { desde: number; hasta: number } }) {
  const max = Math.max(1, ...barras);
  const total = Math.max(1, barras.length);

  return (
    <div className="cr-histo-barras" aria-hidden="true">
      {barras.map((n, i) => {
        const centro = (i + 0.5) / total;
        const pasa = centro >= rango.desde && centro <= rango.hasta;
        return (
          <span
            key={i}
            className={`cr-histo-barra${pasa ? " pasa" : ""}`}
            style={{ height: `${Math.max(8, Math.sqrt(n / max) * 100)}%` }}
          />
        );
      })}
    </div>
  );
}
