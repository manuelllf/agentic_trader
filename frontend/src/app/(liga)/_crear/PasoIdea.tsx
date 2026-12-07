"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  convertirFrase,
  enviarIntencion,
  type Catalogo,
  type ConvertirResultado,
  type EstiloCatalogo,
  type InterpretacionIdea,
  type Mercado,
  type ReglaElegida,
} from "@/lib/liga/api";
import { miles } from "@vennett/liga-dominio";
import { normalizeLocale } from "@/i18n/locale";
import { Hoja } from "../_ui/Hoja";
import { AvisoCrear, CabGrupo } from "./piezas";
import { ajustarNEmpresas } from "./cartera";
import { enLista } from "./frase";
import {
  marcarFragmentos,
  normalizarRespuestaConvertir,
  type PropuestaNormalizada,
} from "./propuesta";
import { tieneLista, valorRegla } from "./reglaTexto";

type Cambios = Partial<Omit<EstiloCatalogo, "clave">> & { interpretacion?: InterpretacionIdea[] };
type Props = {
  catalogo: Catalogo;
  mercado: Mercado | null;
  idea: string;
  reglas: ReglaElegida[];
  /** Empresas que lleva ya la estrategia: proponer reglas no lo cambia salvo una lista cerrada. */
  nEmpresas?: number;
  estrategiaId?: string;
  tieneEstrategias?: boolean;
  quedan: number | null;
  alCambiarQuedan: (n: number) => void;
  alCambiarIdea: (idea: string) => void;
  alCambiarOcupado: (ocupado: boolean) => void;
  actualizarB: (cambios: Cambios) => void;
  irReglas: () => void;
};
const MARCAS = { exacta: "✓", aproximada: "≈", no_disponible: "–" };

/** Lo que el conversor entendió (usado también en la hoja de añadir reglas de PasoReglas). */
export function Propuesta({ propuesta, alUsar }: { propuesta: ConvertirResultado; alUsar: () => void }) {
  const t = useTranslations();
  return (
    <section className="cr-fundido" aria-label={t("builder_idea_interpretation")}>
      <CabGrupo>{t("builder_idea_entendido")}</CabGrupo>
      <div className="cr-grupo">
        {propuesta.interpretacion.map((item, i) => (
          <div className="cr-celda con-marca" key={i}>
            <span className={`cr-marca ${item.tipo}`} aria-label={t(`builder_idea_${item.tipo}`)}>
              {MARCAS[item.tipo]}
            </span>
            <span className="t">
              <b>{item.intencion}</b>
              <small>{item.motivo}</small>
            </span>
          </div>
        ))}
      </div>
      <p className="cr-pie">{t("builder_idea_leyenda")}</p>
      {propuesta.reglas.length > 0 && (
        <div className="cr-bloque-boton">
          <button type="button" className="cr-boton" onClick={alUsar}>
            {t("builder_idea_usar")}
          </button>
        </div>
      )}
    </section>
  );
}

/** Frase del usuario con los fragmentos aplicados resaltados. */
function FraseMarcada({ frase, fragmentos }: { frase: string; fragmentos?: readonly (string | null | undefined)[] }) {
  const segmentos = useMemo(() => {
    if (!fragmentos || fragmentos.length === 0) return [{ texto: frase, marcado: false }];
    return marcarFragmentos(frase, fragmentos);
  }, [frase, fragmentos]);

  return (
    <p className="cr-dicho">
      {segmentos.map((s, i) => (s.marcado ? <mark key={i}>{s.texto}</mark> : <span key={i}>{s.texto}</span>))}
    </p>
  );
}

/** Esqueleto de la propuesta mientras el conversor trabaja. */
function EsqueletoPropuesta() {
  return (
    <div className="cr-grupo cr-fundido" aria-hidden="true" style={{ marginTop: 16 }}>
      {[0, 1, 2].map((i) => (
        <div className="cr-celda con-marca" key={i}>
          <span className="cr-esq" style={{ width: 24, height: 24, borderRadius: "50%" }} />
          <span className="t">
            <span className="cr-esq" style={{ width: "60%", height: 15 }} />
            <span className="cr-esq" style={{ width: "85%", height: 13, marginTop: 6 }} />
          </span>
        </div>
      ))}
    </div>
  );
}

export function PasoIdea({
  catalogo,
  mercado,
  idea,
  reglas,
  nEmpresas,
  estrategiaId,
  tieneEstrategias = true,
  quedan,
  alCambiarQuedan,
  alCambiarIdea,
  alCambiarOcupado,
  actualizarB,
  irReglas,
}: Props) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [estiloAbierto, setEstiloAbierto] = useState<string | null>(null);
  const [propuestaRaw, setPropuestaRaw] = useState<ConvertirResultado | null>(null);
  const [propuesta, setPropuesta] = useState<PropuestaNormalizada | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intencionAbierta, setIntencionAbierta] = useState(false);
  const [intencion, setIntencion] = useState("");
  const [enviandoIntencion, setEnviandoIntencion] = useState(false);
  const [errorIntencion, setErrorIntencion] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function enviar() {
    if (!intencion.trim() || enviandoIntencion) return;
    setEnviandoIntencion(true);
    setErrorIntencion(null);
    try {
      const resultado = await enviarIntencion(intencion.trim());
      if (resultado !== null) setErrorIntencion(resultado);
      else {
        setIntencion("");
        setIntencionAbierta(false);
        setAviso(t("builder_intencion_ok"));
      }
    } finally {
      setEnviandoIntencion(false);
    }
  }

  async function proponer() {
    if (!idea.trim() || ocupado) return;
    setOcupado(true);
    alCambiarOcupado(true);
    setError(null);
    setPropuesta(null);
    setPropuestaRaw(null);
    try {
      const r = await convertirFrase(idea.trim(), estrategiaId, { ampliado: true });
      if (typeof r === "string") setError(r);
      else {
        setPropuestaRaw(r);
        setPropuesta(normalizarRespuestaConvertir(r, catalogo));
        alCambiarQuedan(r.quedan);
      }
    } catch {
      setError(t("builder_idea_error"));
    } finally {
      setOcupado(false);
      alCambiarOcupado(false);
    }
  }

  function alternarItem(indice: number) {
    setPropuesta((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item, i) => (i === indice ? { ...item, activa: !item.activa } : item)),
      };
    });
  }

  function cancelarPropuesta() {
    setPropuesta(null);
    setPropuestaRaw(null);
    setError(null);
  }

  function usarPropuesta() {
    if (!propuesta) return;
    const activas = propuesta.items.filter((i) => i.activa);
    const nuevas: ReglaElegida[] = activas
      .filter((r) => catalogo.reglas.some((c) => c.clave === r.clave) && !reglas.some((e) => e.clave === r.clave))
      .map((r) => ({ clave: r.clave, params: r.params }));
    const combinadas = [...reglas, ...nuevas];
    const nBase = nEmpresas ?? (catalogo.n_empresas?.includes(5) ? 5 : (catalogo.n_empresas?.[0] ?? 5));
    actualizarB({
      reglas: combinadas,
      n_empresas: ajustarNEmpresas(nBase, combinadas, catalogo.reglas),
      interpretacion: propuestaRaw?.interpretacion ?? [],
    });
    irReglas();
  }

  function empezarCon(estilo: EstiloCatalogo) {
    const { clave: _clave, ...receta } = estilo;
    void _clave;
    setEstiloAbierto(null);
    actualizarB({ ...structuredClone(receta), interpretacion: [] });
    irReglas();
  }

  const estilo = catalogo.estilos.find((e) => e.clave === estiloAbierto);
  const recuento = (clave: string) => mercado?.estilos[clave]?.pasan;
  const sinUsos = quedan !== null && quedan <= 0;
  const mostrarContador = quedan !== null && quedan <= 10;
  const mostrarEjemplo = !idea.trim() && !tieneEstrategias;
  const activas = propuesta ? propuesta.items.filter((i) => i.activa) : [];

  return (
    <div className="paso-idea">
      {ocupado ? (
        <div className="cr-bloque-idea cr-fundido">
          <FraseMarcada frase={idea} />
          <EsqueletoPropuesta />
        </div>
      ) : propuesta ? (
        <section className="cr-bloque-idea cr-fundido" aria-label={t("builder_idea_interpretation")}>
          <FraseMarcada frase={idea} fragmentos={activas.map((i) => i.fragmento)} />
          <button type="button" className="cr-enlace pequeno cr-cambiar-frase" onClick={cancelarPropuesta}>
            {t("app_crear_cambiar_frase")}
          </button>

          <h3 className="cr-prop-titulo">
            {t(propuesta.items.length > 0 ? "app_crear_te_proponemos" : "app_crear_sin_reglas_propuestas")}
          </h3>

          {propuesta.items.length > 0 && (
            <div className="cr-prop-lista">
              {propuesta.items.map((item, idx) => {
                const def = catalogo.reglas.find((r) => r.clave === item.clave);
                const titulo = def?.titulo ?? item.clave;
                return (
                  <button
                    key={`${item.clave}-${idx}`}
                    type="button"
                    role="checkbox"
                    aria-checked={item.activa}
                    className={`cr-prop-fila${item.activa ? "" : " apagada"}`}
                    onClick={() => alternarItem(idx)}
                  >
                    <span className="cr-prop-texto">
                      <b>{titulo}</b>
                      {item.detalle && <small>{item.detalle}</small>}
                    </span>
                    <span className={`cr-casilla${item.activa ? " activa" : ""}`} aria-hidden="true">
                      {item.activa && (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                          strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <path d="m5 12.5 4.5 4.5L19 7.5" />
                        </svg>
                      )}
                    </span>
                  </button>
                );
              })}
              {propuesta.sinAplicar.length > 0 && (
                <p className="cr-prop-sin-aplicar">
                  {t("app_crear_sin_aplicar", { lista: enLista(propuesta.sinAplicar, locale) })}
                </p>
              )}
            </div>
          )}

          {propuesta.items.length > 0 ? (
            <div className="cr-bloque-boton">
              {/* La cifra del servidor es para todas las propuestas: al desmarcar alguna deja de valer. */}
              {propuesta.cumplen !== null && activas.length === propuesta.items.length && (
                <p className="cr-prop-cumplen">
                  {activas.length > 0 && propuesta.cumplen === 0 ? (
                    <><b>{t("app_crear_ninguna_todo")}</b> {t("app_crear_desmarca_una")}</>
                  ) : (
                    <><b className="num">{miles(propuesta.cumplen, locale)}</b> {t("app_crear_cumplen_hoy", { count: propuesta.cumplen })}</>
                  )}
                </p>
              )}
              <button
                type="button"
                className="cr-boton cr-pastilla"
                disabled={activas.length === 0}
                onClick={usarPropuesta}
              >
                {activas.length === 0
                  ? t("app_crear_elige_una")
                  : t("app_crear_usar_reglas", { count: activas.length })}
              </button>
            </div>
          ) : (
            <div className="cr-bloque-boton">
              <button type="button" className="cr-boton cr-pastilla" onClick={cancelarPropuesta}>
                {t("app_crear_probar_otra")}
              </button>
            </div>
          )}
        </section>
      ) : (
        <div className="cr-bloque-idea">
          <div className="cr-caja-palabras">
            <textarea
              id="idea-frase"
              className="cr-area cr-area-grande"
              rows={4}
              maxLength={300}
              aria-label={t("app_crear_placeholder")}
              placeholder={t("app_crear_placeholder")}
              value={idea}
              disabled={ocupado}
              onChange={(e) => {
                alCambiarIdea(e.target.value);
                setError(null);
              }}
            />
            <div className="cr-caja-pie">
              <span className="cr-caja-quedan" role="status">
                {mostrarContador
                  ? t(estrategiaId ? "app_crear_quedan_estrategia" : "app_crear_quedan_mes", { count: Math.max(0, quedan!) })
                  : ""}
              </span>
              <button
                type="button"
                className="cr-caja-btn"
                disabled={ocupado || !idea.trim() || sinUsos}
                onClick={proponer}
              >
                {t(ocupado ? "builder_idea_proponiendo" : "app_crear_proponer")}
              </button>
            </div>
          </div>

          {error && <p className="cr-pie mal" role="alert">{error}</p>}

          {mostrarEjemplo && (
            <button
              type="button"
              className="cr-ejemplo"
              onClick={() => alCambiarIdea(t("app_crear_ejemplo_texto"))}
            >
              {t("app_crear_por_ejemplo")}{" "}
              <b>{t("app_crear_ejemplo_texto")}</b>
            </button>
          )}

          <div className="cr-estilos-cab">
            <h3>{t("app_crear_o_estilo")}</h3>
            {mercado && <span>{t("app_crear_pasan_hoy")}</span>}
          </div>

          <div className="cr-carril">
            {catalogo.estilos.map((e) => {
              const n = recuento(e.clave);
              return (
                <button
                  type="button"
                  className="cr-estilo-card idea-estilo"
                  key={e.clave}
                  aria-haspopup="dialog"
                  onClick={() => setEstiloAbierto(e.clave)}
                >
                  <b className="cr-estilo-titulo">{t(`builder_style_${e.clave}_titulo`)}</b>
                  {n !== undefined && <span className="cr-estilo-num num idea-recuento">{miles(n, locale)}</span>}
                </button>
              );
            })}
          </div>

          <div className="cr-enlaces-pie">
            <button
              type="button"
              className="cr-enlace pequeno cr-desde-cero"
              onClick={() => {
                actualizarB({ reglas: [], interpretacion: [] });
                irReglas();
              }}
            >
              {t("app_crear_desde_cero")}
            </button>
            <p className="cr-pie cr-pie-intencion">
              <button type="button" onClick={() => { setIntencionAbierta(true); setErrorIntencion(null); }}>
                {t("builder_intencion_abrir")}
              </button>
            </p>
          </div>
        </div>
      )}

      <Hoja
        abierta={!!estilo}
        titulo={estilo ? t(`builder_style_${estilo.clave}_titulo`) : ""}
        cancelar={t("builder_cancelar")}
        accion={t("builder_empezar")}
        onAccion={() => estilo && empezarCon(estilo)}
        onCerrar={() => setEstiloAbierto(null)}
      >
        {estilo && (
          <div className="cr-hoja-pad">
            {recuento(estilo.clave) !== undefined && (
              <>
                <p className="cr-valor-gr num">{miles(recuento(estilo.clave)!, locale)}</p>
                <p className="cr-valor-sub">{t("builder_estilo_pasan", { total: miles(mercado!.n, locale) })}</p>
              </>
            )}
            <CabGrupo>{t("builder_estilo_reglas")}</CabGrupo>
            <div className="cr-grupo cr-reglas-estilo">
              {estilo.reglas.map((r) => {
                const def = catalogo.reglas.find((c) => c.clave === r.clave);
                return (
                  <div className={`cr-celda${def && tieneLista(def) ? " apilada" : ""}`} key={r.clave}>
                    <span className="t"><b className="normal">{def?.titulo ?? r.clave}</b></span>
                    <span className="valor">{def ? valorRegla(def, r, catalogo.sectores ?? {}, t, locale) : ""}</span>
                  </div>
                );
              })}
            </div>
            <div className="cr-texto" style={{ margin: "20px 4px 0" }}>
              <p><b>{t("builder_idea_mira")}</b> {t(`builder_style_${estilo.clave}_mira`)}</p>
              <p><b>{t("builder_idea_cuesta")}</b> {t(`builder_style_${estilo.clave}_cuesta`)}</p>
            </div>
            <p className="cr-pie" style={{ margin: "16px 4px 0" }}>{t("builder_estilo_nota")}</p>
          </div>
        )}
      </Hoja>

      <Hoja
        abierta={intencionAbierta}
        titulo={t("builder_intencion_titulo")}
        cancelar={t("builder_cancelar")}
        accion={t("builder_intencion_enviar")}
        accionDesactivada={enviandoIntencion || !intencion.trim()}
        onAccion={enviar}
        onCerrar={() => { setIntencionAbierta(false); setIntencion(""); setErrorIntencion(null); }}
      >
        <div className="cr-hoja-pad">
          <div className="cr-grupo" style={{ marginTop: 4 }}>
            <textarea
              id="idea-intencion-texto"
              className="cr-area"
              rows={3}
              maxLength={160}
              aria-label={t("builder_intencion_abrir")}
              aria-describedby="idea-intencion-ayuda"
              placeholder={t("builder_intencion_ejemplo")}
              value={intencion}
              disabled={enviandoIntencion}
              onChange={(e) => setIntencion(e.target.value)}
            />
          </div>
          {errorIntencion && <p className="cr-pie mal" role="alert">{errorIntencion}</p>}
          <p id="idea-intencion-ayuda" className="cr-pie">
            <span aria-live="polite">{intencion.length}/160</span>. {t("builder_intencion_ayuda")}
          </p>
        </div>
      </Hoja>
      {aviso && <AvisoCrear texto={aviso} onFin={() => setAviso(null)} />}
    </div>
  );
}
