"use client";

// Sección «Tu idea» de la portada (maqueta v31): globo compacto, selector de los 7 estilos como radiogroup
// y criba en tres pasos con selector de tamaño de cartera (3, 5, 7 o 10 empresas).

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "@/components/Enlace";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ORDEN_ESTILOS, type PortadaDemo } from "@/lib/liga/portada";
import { CLAVES_PESO, ESTILOS, slugDeEstilo, valorRegla } from "../estrategias/estilos";
import { hrefPublico } from "../_ui/enlacesPublicos";
import { Globo, decodificarMapa } from "./globo/motor";
import { decimal, diaMes, miles, type Idioma } from "./formato";

const OPCIONES_N = [3, 5, 7, 10] as const;
type TamanoCartera = (typeof OPCIONES_N)[number];

type Props = { datos: PortadaDemo | null; idioma: Idioma };

export function Demo({ datos, idioma }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [k, setK] = useState(0);
  const [nEmpresas, setNEmpresas] = useState<TamanoCartera>(5);
  const claveActual = ORDEN_ESTILOS[k];
  const estiloDemo = datos?.estilos[claveActual];
  const [cuentaGlobo, setCuentaGlobo] = useState<number | null>(null);
  const idLimiteN = useId();

  const lienzo = useRef<HTMLCanvasElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const globo = useRef<Globo | null>(null);
  const botones = useRef<(HTMLButtonElement | null)[]>([]);

  const bits = useMemo(
    () => (datos ? ORDEN_ESTILOS.map((c) => decodificarMapa(datos.estilos[c].mapa, datos.total)) : []),
    [datos],
  );
  const elegidas = useMemo(
    () => (estiloDemo ? (estiloDemo.elegidas ?? estiloDemo.cinco) : []),
    [estiloDemo],
  );
  const elegidasVisibles = useMemo(() => elegidas.slice(0, nEmpresas), [elegidas, nEmpresas]);

  // El globo vive fuera de React: se monta con los datos y se destruye al desmontar o cambiar de idioma.
  useEffect(() => {
    if (!datos || !lienzo.current || !caja.current) return;
    const g = new Globo(lienzo.current, caja.current, {
      total: datos.total,
      anillos: datos.anillos.map((a) => ({ rango: a.rango, etiqueta: t("portada_anillo", { musd: miles(a.musd, idioma) }) })),
      alContar: setCuentaGlobo,
      alTocar: () => {},
    });
    globo.current = g;
    return () => { g.destruir(); globo.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el globo solo se recrea si cambian los datos o el idioma
  }, [datos, idioma]);

  // Al cambiar estilo o tamaño de cartera, actualiza el globo.
  useEffect(() => {
    if (!datos || !globo.current || !estiloDemo) return;
    globo.current.encender(
      bits[k],
      elegidasVisibles.map((c) => ({ ticker: c.ticker, rango: c.rango })),
      estiloDemo.pasan,
    );
  }, [datos, bits, estiloDemo, elegidasVisibles, k]);

  const estiloCatalogo = ESTILOS.find((e) => e.clave === claveActual) ?? ESTILOS[0];
  const total = datos?.total ?? null;
  const pasan = estiloDemo?.pasan ?? null;
  const cuenta = datos && cuentaGlobo !== null ? cuentaGlobo : (pasan ?? 0);
  const nMostradas = datos ? elegidasVisibles.length : nEmpresas;
  const hayOpcionesDeshabilitadas = Boolean(datos && elegidas.length < OPCIONES_N[OPCIONES_N.length - 1]);
  const descartadas = datos && pasan !== null ? Math.max(datos.total - pasan, 0) : 0;
  const resto = datos && pasan !== null ? Math.max(pasan - nMostradas, 0) : 0;
  const anchoFiltro = datos && pasan !== null
    ? Math.max((pasan / Math.max(datos.total, 1)) * 100, 2).toFixed(1) : "0";
  const anchoCorte = datos && pasan !== null
    ? Math.max((nMostradas / Math.max(pasan, 1)) * 100, 2).toFixed(1) : "0";
  const nombreEstilo = t(`builder_style_${claveActual}_titulo`);
  const avisoN = nMostradas === 3 ? t("portada_criba_aviso_3") : nMostradas === 10 ? t("portada_criba_aviso_10") : "";
  const pct = (valor: number) => `${valor}${idioma === "es" ? " %" : "%"}`;
  const senalarEmpresa = (indice: number) => {
    globo.current?.senalar(indice, -1);
  };
  const enviarIdea = (ev: FormEvent) => {
    ev.preventDefault();
    const texto = idea.trim();
    if (!texto) return;
    const destino = `/crear?idea=${encodeURIComponent(texto)}`;
    router.push(hrefPublico(`/registrar?next=${encodeURIComponent(destino)}`, idioma));
  };

  const moverEstilo = (indice: number, tecla: string) => {
    const paso = tecla === "ArrowDown" || tecla === "ArrowRight" ? 1 : tecla === "ArrowUp" || tecla === "ArrowLeft" ? -1 : 0;
    if (!paso) return null;
    const siguiente = (indice + paso + ORDEN_ESTILOS.length) % ORDEN_ESTILOS.length;
    setK(siguiente);
    botones.current[siguiente]?.focus();
    return siguiente;
  };

  return (
    <section className="seccion sand" id="tu-idea" aria-labelledby="titular">
      <div className="contenedor">
        <div className="cab-seccion">
          <span className="ceja">{t("portada_tu_idea_ceja")}</span>
          <h2 id="titular">
            {datos
              ? t.rich("portada_titular", { pasan: miles(cuenta, idioma), n: nMostradas, num: (c) => <span className="num-d">{c}</span> })
              : t("portada_titular_sin_datos")}
          </h2>
        </div>

        <div className="demo">
          <div className="demo-lado">
            {datos && pasan !== null && (
              <div className="globo-caja" aria-label={t("portada_globo_aria", { total: miles(datos.total, idioma) })}>
                <div className="globo-lienzo" ref={caja}>
                  <canvas ref={lienzo} role="img" aria-label={t("portada_globo_estado", {
                    pasan: miles(pasan, idioma), total: miles(datos.total, idioma),
                    estilo: nombreEstilo, nombres: elegidasVisibles.map((c) => c.nombre).join(", "),
                  })} />
                </div>
                <p className="nota ayuda">{t("portada_globo_ayuda")}</p>
              </div>
            )}

            <form className="idea-propia" onSubmit={enviarIdea}>
              <input
                type="text"
                value={idea}
                onChange={(ev) => setIdea(ev.target.value)}
                placeholder={t("portada_idea_placeholder")}
                aria-label={t("portada_idea_placeholder")}
                maxLength={500}
              />
              <button type="submit" className="btn pri" disabled={!idea.trim()}>
                {t("portada_idea_boton")}
              </button>
            </form>
            <p className="nota estilos-pista" id="estilos-pista">{t("portada_estilos_pista")}</p>
            <div className="estilos" role="radiogroup" aria-labelledby="estilos-pista">
              {ORDEN_ESTILOS.map((clave, j) => (
                <button
                  key={clave}
                  ref={(b) => { botones.current[j] = b; }}
                  type="button"
                  className="estilo-tarjeta"
                  role="radio"
                  aria-checked={j === k}
                  tabIndex={j === k ? 0 : -1}
                  onClick={() => setK(j)}
                  onKeyDown={(ev) => {
                    if (moverEstilo(j, ev.key) !== null) ev.preventDefault();
                  }}
                >
                  {t(`builder_style_${clave}_titulo`)}
                </button>
              ))}
            </div>
          </div>

          <div className="demo-panel">
            <div className="criba-caja">
              <div className="criba">
                <ol className="criba-pasos">
                  <li className="criba-paso">
                    <div className="criba-num">
                      <b className="cifra">{total !== null ? miles(total, idioma) : t("portada_sin_datos")}</b>
                      <span>{t("portada_criba_empresas")}</span>
                    </div>
                    <div className="criba-cuerpo">
                      <h3>{t("portada_criba_paso1_t")}</h3>
                      <p>
                        {datos?.notas_del
                          ? t("portada_criba_paso1_p", { fecha: diaMes(datos.notas_del, idioma) })
                          : t("portada_criba_paso1_p_sin_fecha")}
                      </p>
                      <div className="criba-barra"><span style={{ width: "100%" }} /></div>
                    </div>
                  </li>

                  <li className="criba-paso">
                    <div className="criba-num">
                      <b className="cifra">{pasan !== null ? miles(pasan, idioma) : t("portada_sin_datos")}</b>
                      <span>{t("portada_criba_pasan")}</span>
                    </div>
                    <div className="criba-cuerpo">
                      <h3>{t("portada_criba_paso2_t")}</h3>
                      <p>
                        {datos && pasan !== null
                          ? t("portada_criba_paso2_p", { descartadas: miles(descartadas, idioma) })
                          : t("portada_criba_paso2_p_sin_datos")}
                      </p>
                      <ul className="criba-filas">
                        {estiloCatalogo.reglas.map((r) => (
                          <li key={r.clave}>
                            <span>{t(`estr_regla_titulo_${r.clave}`)}</span>
                            <b className="cifra">{valorRegla(r, t, idioma)}</b>
                          </li>
                        ))}
                      </ul>
                      <div className="criba-barra"><span style={{ width: `${anchoFiltro}%` }} /></div>
                    </div>
                  </li>

                  <li className="criba-paso">
                    <div className="criba-num">
                      <b className="cifra">{datos ? nMostradas : t("portada_sin_datos")}</b>
                      <span>{t("portada_criba_entran")}</span>
                    </div>
                    <div className="criba-cuerpo">
                      <h3>{t("portada_criba_paso3_t", { n: nMostradas })}</h3>
                      <div className="criba-n" role="group" aria-label={t("portada_criba_n_label")}>
                        <span>{t("portada_criba_n_label")}</span>
                        {OPCIONES_N.map((opcion) => {
                          const deshabilitada = Boolean(datos && opcion > elegidas.length);
                          return (
                            <button
                              key={opcion}
                              type="button"
                              aria-pressed={!deshabilitada && nEmpresas === opcion}
                              aria-disabled={deshabilitada || undefined}
                              aria-describedby={deshabilitada ? idLimiteN : undefined}
                              onClick={() => {
                                if (!deshabilitada) setNEmpresas(opcion);
                              }}
                            >
                              {opcion}
                            </button>
                          );
                        })}
                      </div>
                      {hayOpcionesDeshabilitadas && (
                        <p className="criba-aviso" id={idLimiteN}>
                          {t("portada_criba_limite_n", { disponibles: elegidas.length })}
                        </p>
                      )}
                      <p>
                        {datos && pasan !== null
                          ? t("portada_criba_paso3_p", { pasan: miles(pasan, idioma), n: nMostradas, resto: miles(resto, idioma) })
                          : t("portada_criba_paso3_p_sin_datos", { n: nMostradas })}
                      </p>
                      {avisoN && <p className="criba-aviso">{avisoN}</p>}
                      <ul className="criba-filas criba-pesos">
                        {CLAVES_PESO.map((clavePeso) => (
                          <li key={clavePeso}>
                            <span>{t(`estr_peso_${clavePeso}`)}</span>
                            <b className="cifra">{pct(estiloCatalogo.pesos[clavePeso] ?? 0)}</b>
                          </li>
                        ))}
                      </ul>
                      {elegidasVisibles.length > 0 && (
                        <>
                          <p className="criba-sub">{t("portada_criba_entrarian", { n: nMostradas })}</p>
                          <ol className="cinco">
                            {elegidasVisibles.map((c, i) => (
                              <li
                                key={c.ticker}
                                onMouseEnter={() => senalarEmpresa(i)}
                                onClick={() => senalarEmpresa(i)}
                              >
                                <span>{c.nombre}</span>
                                <b className="cifra">{t("portada_criba_nota", { nota: decimal(c.nota, idioma) })}</b>
                              </li>
                            ))}
                          </ol>
                        </>
                      )}
                      <div className="criba-barra"><span style={{ width: `${anchoCorte}%` }} /></div>
                    </div>
                  </li>
                </ol>
                {datos?.notas_del && (
                  <p className="nota">
                    {t("portada_criba_nota_real", { fecha: diaMes(datos.notas_del, idioma), total: miles(datos.total, idioma) })}
                  </p>
                )}
                {!datos && <p className="nota">{t("portada_criba_nota_sin_datos")}</p>}
              </div>
            </div>
            <p className="demo-acciones">
              <Link className="btn pri" href={hrefPublico(`/registrar?next=${encodeURIComponent(`/crear?estilo=${claveActual}`)}`, idioma)}>
                {t("portada_criba_crear_estilo")}
              </Link>
              <Link className="btn" href={hrefPublico(`/estrategias/${slugDeEstilo(claveActual)}`, idioma)}>
                {t("portada_criba_ver_estilo")}
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
