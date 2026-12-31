"use client";

// Secciones de la portada (maqueta v31): hero con garantías, problema, globo de la demo, tres referencias
// de la casa, confianza con tarjeta oscura simulada, boletín, suscripción y crucigrama críptico.

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "@/components/Enlace";
import { useTranslations } from "next-intl";
import TurnstileWidget from "@/components/TurnstileWidget";
import type { EstadoCriptico } from "@/lib/criptico/estado";
import { ESTRATEGIAS_CASA } from "../estrategias/casas";
import { Boton } from "../_ui/Boton";
import { CASA } from "../_ui/casa";
import { Marca } from "../_ui/Marca";
import { hrefPublico } from "../_ui/enlacesPublicos";
import type { CasaAcumulada } from "@/lib/liga/portada";
import type { Lienzo } from "./curvas";
import { Horquilla } from "./Horquilla";
import {
  diaMes, diaMesCorto, miles, porcentaje, puntosPorcentuales, type Idioma,
} from "./formato";

export type ArticuloPortada = { slug: string; titulo: string; publicado_en: string };

type NombreIcono = "check" | "idea" | "agente" | "caida" | "nota";

const TRAZOS_ICONO: Record<NombreIcono, ReactNode> = {
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  idea: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4" /></>,
  agente: <><rect x="6" y="6" width="12" height="12" rx="2.5" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" /><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" /></>,
  caida: <><path d="M12 3v4M12 17v4" /><rect x="9" y="7" width="6" height="10" rx="1" /><path d="M18.5 9.5v5m0 0l-2-2m2 2l2-2" /></>,
  nota: <><path d="M4 16a8 8 0 0 1 16 0" /><path d="M12 16l3.5-4.5" /><circle cx="12" cy="16" r="1" /></>,
};

function Icono({ nombre }: { nombre: NombreIcono }) {
  return (
    <span className="icono" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        {TRAZOS_ICONO[nombre]}
      </svg>
    </span>
  );
}

export function Hero({ total, pasanCalidad, elegidasCalidad, idioma }: {
  total: number | null; pasanCalidad: number | null; elegidasCalidad: number | null; idioma: Idioma;
}) {
  const t = useTranslations();
  return (
    <section className="hero-portada">
      <div className="contenedor hero-grid">
        <div className="hero-texto">
          <h1>{t("portada_promesa")}<span className="punto">.</span></h1>
          <p className="bajada">
            {total ? t("portada_promesa_sub") : t("portada_promesa_sub_sin_datos")}
          </p>
          <div className="acciones">
            <a className="btn pri" href="#tu-idea">{t("portada_cta_probar")}</a>
            <Link prefetch={false} className="btn" href={hrefPublico("/estrategias", idioma)}>{t("portada_cta_estrategias")}</Link>
          </div>
          <ul className="garantias" aria-label={t("portada_garantias_aria")}>
            <li><Icono nombre="check" />{t("portada_garantia_banco")}</li>
            <li><Icono nombre="check" />{t("portada_garantia_tarjeta")}</li>
            <li><Icono nombre="check" />{t("portada_garantia_dinero")}</li>
          </ul>
        </div>

        <div className="hero-visual" aria-hidden="true">
          <div className="mock">
            <div className="mock-cab">
              <span className="tile"><Icono nombre="idea" /></span>
              <div>
                <b>{t("builder_style_calidad_titulo")}</b>
              </div>
            </div>
            {total !== null && pasanCalidad !== null && elegidasCalidad !== null ? (
              <div className="cuadro-resultado-cifras">
                <div><small>{t("portada_mock_analizadas")}</small><b className="cifra">{miles(total, idioma)}</b></div>
                <div><small>{t("portada_mock_pasan_calidad")}</small><b className="cifra">{miles(pasanCalidad, idioma)}</b></div>
                <div><small>{t("portada_mock_elegidas")}</small><b className="cifra">{miles(elegidasCalidad, idioma)}</b></div>
              </div>
            ) : (
              <p className="nota">{t("portada_criba_nota_sin_datos")}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

const DOLORES = ["hoja", "banco", "miedo"] as const;

export function Dolor() {
  const t = useTranslations();
  return (
    <section className="seccion" id="problema" aria-labelledby="problema-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="problema-t">{t("portada_dolor_titulo")}<span className="punto">.</span></h2>
        </div>
        <ol className="linea-semana">
          {DOLORES.map((dolor) => (
            <li key={dolor}>
              <h3>{t(`portada_dolor_${dolor}_titulo`)}</h3>
              <p className="nota">{t(`portada_dolor_${dolor}_texto`)}</p>
            </li>
          ))}
        </ol>
        <p className="dolor-cierre">{t("portada_dolor_cierre")}</p>
      </div>
    </section>
  );
}

const ICONO_CASA: Record<"alpha" | "lambda" | "omega", NombreIcono> = {
  alpha: "agente", omega: "caida", lambda: "nota",
};

// Las tres miniaturas comparten escala: a más rentabilidad, más arriba termina la línea.
function lienzoMini(casas: CasaAcumulada[]): Lienzo | null {
  const valores = [0];
  for (const c of casas) {
    for (const p of c.serie) valores.push(p.rentabilidad, p.sp);
  }
  if (valores.length === 1) return null;
  const maximo = Math.max(...valores);
  const minimo = Math.min(...valores);
  return { ancho: 120, alto: 44, margen: 5, maximo: maximo === minimo ? maximo + 1 : maximo, minimo };
}

export function ReferenciasCasa({ casas, idioma }: { casas: CasaAcumulada[]; idioma: Idioma }) {
  const t = useTranslations();
  const lienzo = lienzoMini(casas);
  const hayDatos = casas.some((c) => c.acumulado !== null);
  return (
    <section className="seccion" aria-labelledby="casa-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="casa-t">{t("portada_casa_titulo")}<span className="punto">.</span></h2>
          <p className="bajada">{t("portada_casa_bajada")}</p>
        </div>

        <div className="filas-casa">
          {ESTRATEGIAS_CASA.map((e) => {
            const datos = casas.find((c) => c.casa === e.clave);
            const serie = datos?.serie ?? [];
            const valoresCasa = [0, ...serie.map((p) => p.rentabilidad)];
            const valoresSp = [0, ...serie.map((p) => p.sp)];
            const ultimo = serie[serie.length - 1];
            const delante = ultimo ? ultimo.rentabilidad >= ultimo.sp : true;
            return (
              <Link key={e.slug} prefetch={false} className="fila-casa" href={hrefPublico(`/estrategias/${e.slug}`, idioma)}>
                <span className="tile"><Icono nombre={ICONO_CASA[e.clave]} /></span>
                <span className="fc-texto">
                  <b>{CASA[e.clave].nombre}</b>
                  <small className="fc-ver">{t("portada_casa_ver")}</small>
                </span>
                <span className="fc-cifras">
                  <b className="cifra">
                    {datos?.acumulado != null ? porcentaje(datos.acumulado, idioma) : t("portada_sin_datos")}
                  </b>
                  {datos?.dif_sp_acumulada != null && (
                    <small className={datos.dif_sp_acumulada >= 0 ? "pos-v" : "neg-v"}>
                      {t("portada_casa_alfa", { valor: puntosPorcentuales(datos.dif_sp_acumulada, idioma) })}
                    </small>
                  )}
                </span>
                {datos?.desde && datos.n_jornadas > 0 && (
                  <small className="fc-periodo">
                    {datos.sp_acumulado != null
                      ? t("portada_casa_desde_sp", {
                        fecha: diaMes(datos.desde, idioma),
                        n: datos.n_jornadas,
                        sp: porcentaje(datos.sp_acumulado, idioma),
                      })
                      : t("portada_casa_desde", { fecha: diaMes(datos.desde, idioma), n: datos.n_jornadas })}
                  </small>
                )}
                {serie.length > 0 && lienzo && (
                  <span className="fc-mini" aria-hidden="true">
                    <Horquilla className="horquilla-mini" estrategia={valoresCasa} sp={valoresSp}
                      lienzo={lienzo} delante={delante} id={e.clave} />
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        <p className="nota nota-casa">
          {hayDatos ? t("portada_casa_nota") : t("portada_casa_nota_sin_datos")}{" "}
          <Link prefetch={false} href={hrefPublico("/liga", idioma)}>{t("portada_casa_clasificacion")}</Link>
        </p>
      </div>
    </section>
  );
}

const CONFIANZA = ["banco", "cifrado", "papel"] as const;

const FILAS_CONFIANZA = ["calidad", "dividendo", "crecimiento"] as const;

export function Confianza({ calidad, dividendo, crecimiento, idioma }: {
  calidad: number | null; dividendo: number | null; crecimiento: number | null; idioma: Idioma;
}) {
  const t = useTranslations();
  const porEstilo = { calidad, dividendo, crecimiento };
  const maxPasan = Math.max(0, ...FILAS_CONFIANZA.map((c) => porEstilo[c] ?? 0));
  const filas = FILAS_CONFIANZA.map((clave) => ({ clave, pasan: porEstilo[clave] }));
  return (
    <section className="seccion" id="confianza" aria-labelledby="confianza-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="confianza-t">{t("portada_confianza_titulo")}<span className="punto">.</span></h2>
          <p className="bajada">{t("portada_confianza_bajada")}</p>
        </div>
        <figure className="confianza-tarjeta" role="img" aria-label={t("portada_confianza_alt")}>
          <div aria-hidden="true">
            <div className="confianza-top">
              <Marca className="confianza-marca" />
            </div>
            <div className="confianza-titulo">
              <span className="cf-liga">{t("portada_confianza_liga")}</span>
              <span className="cf-jornada">{t("portada_confianza_sub")}</span>
            </div>
            <div className="confianza-filas">
              {filas.map((fila, i) => (
                <div className="confianza-fila" key={fila.clave}>
                  <span className="cf-pos">{i + 1}</span>
                  <span className="cf-dato">
                    <span className="cf-nombre">{t(`builder_style_${fila.clave}_titulo`)}</span>
                    <span className="cf-barra">
                      <i style={{ width: `${maxPasan > 0 && fila.pasan !== null ? (fila.pasan / maxPasan) * 100 : 0}%` }} />
                    </span>
                  </span>
                  <span className="cf-valor">
                    {fila.pasan !== null ? miles(fila.pasan, idioma) : t("portada_sin_datos")}
                  </span>
                </div>
              ))}
            </div>
            <div className="confianza-chips">
              <span>{t("portada_confianza_chip_banco")}</span>
              <span>{t("portada_confianza_chip_cifrado")}</span>
              <span>{t("portada_confianza_chip_papel")}</span>
            </div>
          </div>
        </figure>
        <p className="confianza-pie">{t("portada_confianza_pie")}</p>
        <ol className="linea-semana">
          {CONFIANZA.map((punto) => (
            <li key={punto}>
              <h3>{t(`portada_confianza_${punto}_titulo`)}</h3>
              <p className="nota">{t(`portada_confianza_${punto}_texto`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const PASOS_SEMANA = ["fija", "cambia", "resultado"] as const;

export function LigaSemana({ idioma }: { idioma: Idioma }) {
  const t = useTranslations();
  return (
    <section className="seccion" id="liga-semana" aria-labelledby="liga-semana-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="liga-semana-t">{t("portada_liga_titulo")}<span className="punto">.</span></h2>
        </div>
        <ol className="linea-semana">
          {PASOS_SEMANA.map((paso) => (
            <li key={paso}>
              <small>{t(`portada_liga_${paso}_dia`)}</small>
              <h3>{t(`portada_liga_${paso}_titulo`)}</h3>
              <p className="nota">{t(`portada_liga_${paso}_texto`)}</p>
            </li>
          ))}
        </ol>
        <Link prefetch={false} className="linea-semana-mas" href={hrefPublico("/como-funciona", idioma)}>
          {t("portada_liga_como")}
        </Link>
      </div>
    </section>
  );
}

const PREGUNTAS = ["precio", "dinero", "consejo", "cambios", "datos", "amigos"] as const;

export function PreguntasFrecuentes() {
  const t = useTranslations();
  return (
    <section className="seccion" id="faq" aria-labelledby="faq-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="faq-t">{t("portada_faq_titulo")}<span className="punto">.</span></h2>
        </div>
        <div className="faq">
          {PREGUNTAS.map((clave, i) => (
            <details key={clave} open={i === 0}>
              <summary>{t(`portada_faq_${clave}_p`)}</summary>
              <p>{t(`portada_faq_${clave}_r`)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ListasAcciones({ idioma }: { idioma: Idioma }) {
  const t = useTranslations();
  // Tres puertas al screener de familias distintas: un sector, un criterio y un índice.
  const listas = [
    { slug: "semiconductores-baratas-sector", titulo: t("pantalla_semi_titulo"), regla: t("pantalla_semi_regla_corta") },
    { slug: "acciones-per-bajo-eeuu", titulo: t("pantalla_per_bajo_titulo"), regla: t("pantalla_per_bajo_regla_corta") },
    { slug: "mejores-sp500", titulo: t("pantalla_top500_titulo"), regla: t("pantalla_top500_regla_corta") },
  ];
  return (
    <section className="seccion" id="listas" aria-labelledby="listas-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="listas-t">{t("portada_listas_titulo")}<span className="punto">.</span></h2>
        </div>
        <div className="grid-tarjetas t3">
          {listas.map((l) => (
            <Link key={l.slug} prefetch={false} className="tarjeta enlace-tarjeta" href={hrefPublico(`/screener/${l.slug}`, idioma)}>
              <h3>{l.titulo}</h3>
              <p>{l.regla}</p>
            </Link>
          ))}
        </div>
        <p className="blog-ver-todo">
          <Link prefetch={false} className="btn" href={hrefPublico("/screener", idioma)}>{t("portada_listas_ver_todas")}</Link>
        </p>
      </div>
    </section>
  );
}

export function BoletinPortadaSeccion({ articulos, idioma }: { articulos: ArticuloPortada[]; idioma: Idioma }) {
  const t = useTranslations();
  const prefijo = idioma === "en" ? "/en" : "";
  return (
    <section className="seccion blog-portada" id="blog" aria-labelledby="blog-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="blog-t">{t("portada_boletin_titulo")}</h2>
          <p className="bajada">{t("portada_boletin_bajada")}</p>
        </div>
        <div className="grid-tarjetas t3">
          {articulos.map((a) => (
            <Link key={a.slug} prefetch={false} className="tarjeta art" href={`${prefijo}/blog/${a.slug}`}>
              <time className="nota" dateTime={a.publicado_en.slice(0, 10)}>{diaMesCorto(a.publicado_en, idioma)}</time>
              <h3>{a.titulo}</h3>
              <span className="enlace-texto">{t("portada_boletin_leer")}</span>
            </Link>
          ))}
        </div>
        <p className="blog-ver-todo">
          <Link prefetch={false} className="btn" href={hrefPublico("/blog", idioma)}>{t("portada_boletin_ver_todo")}</Link>
        </p>
      </div>
    </section>
  );
}

export function SuscripcionBoletin({ idioma }: { idioma: Idioma }) {
  const t = useTranslations();
  const id = useId();
  const [correo, setCorreo] = useState("");
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const [esperando, setEsperando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState("");
  const ocupado = useRef(false);
  if (!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()) return null;

  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!event.currentTarget.checkValidity()) { setError(t("blog_newsletter_invalid")); return; }
    if (!token || ocupado.current) return;
    ocupado.current = true;
    setEsperando(true);
    setError("");
    try {
      const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"}/blog/boletin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ correo, idioma, turnstile: token }),
      });
      if (r.status === 202) { setEnviado(true); return; }
      const datos = await r.json().catch(() => null);
      setError(typeof datos?.detail === "string" ? datos.detail : t("blog_newsletter_error"));
    } catch {
      setError(t("blog_newsletter_error"));
    } finally {
      setToken("");
      setResetKey((v) => v + 1);
      ocupado.current = false;
      setEsperando(false);
    }
  }

  return (
    <section className="seccion" id="boletin" aria-labelledby={`${id}-titulo`}>
      <div className="contenedor">
        {enviado ? (
          <div className="suscribe-banda" role="status">
            <div>
              <h2 id={`${id}-titulo`}>{t("blog_newsletter_check_title")}</h2>
              <p className="nota">{t("blog_newsletter_check_text")} {correo}</p>
            </div>
          </div>
        ) : (
          <form className="suscribe-banda" onSubmit={enviar} noValidate aria-describedby={`${id}-nota`}>
            <div>
              <h2 id={`${id}-titulo`}>{t("blog_newsletter_title")}</h2>
              <p id={`${id}-nota`} className="nota">{t("blog_newsletter_note")}</p>
            </div>
            <div className="suscribe-campos">
              <div className="entrada">
                <input
                  id={`${id}-correo`}
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  maxLength={254}
                  aria-label={t("blog_newsletter_email")}
                  placeholder={t("blog_newsletter_email")}
                  required
                  value={correo}
                  disabled={esperando}
                  onChange={(e) => setCorreo(e.target.value)}
                />
              </div>
              <Boton type="submit" variante="principal" disabled={!token || esperando} aria-busy={esperando}>
                {t("blog_newsletter_button")}
              </Boton>
              <div className="suscribe-turnstile"><TurnstileWidget onToken={setToken} resetKey={resetKey} /></div>
              {error && <p className="suscribe-msg nota" role="alert">{error}</p>}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

export function Crucigrama({ criptico, idioma }: { criptico: Exclude<EstadoCriptico, null>; idioma: Idioma }) {
  const t = useTranslations();
  const hoy = criptico.tipo === "hoy" ? criptico : null;
  // Cada clave va literal para que la comprobación de mensajes por ruta la vea.
  const ayudasPrevia = [t("cr_def"), t("cr_ind"), t("cr_mat"), t("cr_letra")];
  const bajada = hoy
    ? t("portada_cruci_bajada", { numero: hoy.numero, nivel: t(`hoy_nivel_${hoy.nivel}`) })
    : t("portada_cruci_proximo", { fecha: criptico.tipo === "proximo" ? diaMes(criptico.fecha, idioma) : "" });

  return (
    <section className="seccion" id="crucigrama" aria-labelledby="cruci-t">
      <div className="contenedor columna-texto cruci-grid">
        <div className="cruci-col">
          <div className="cab-seccion">
            <h2 id="cruci-t">{t("portada_cruci_titulo")}<span className="punto">.</span></h2>
          </div>
          <p className="bajada">{bajada}</p>
          {hoy && (
            <>
              <p className="pista">{hoy.pista} <span className="enum">({hoy.longitud})</span></p>
              <div className="casillas" role="img" style={{ "--n": hoy.longitud } as React.CSSProperties}
                aria-label={t("portada_cruci_respuesta", { n: hoy.longitud })}>
                {Array.from({ length: hoy.longitud }, (_, i) => <span key={i} className="casilla" />)}
              </div>
            </>
          )}
          <div className="acciones">
            <Link prefetch={false} className="btn pri" href={hrefPublico("/criptico", idioma)}>{t("portada_ir_crucigrama")}</Link>
            <Link prefetch={false} className="btn" href={hrefPublico("/criptico/archivo", idioma)}>{t("portada_mas_crucigramas")}</Link>
          </div>
        </div>

        <div className="cruci-previa" aria-hidden="true">
          <div className="cruci-previa-cab">
            <b>{t("cr_pistas")}</b>
            <p>{t("cr_paso_dos")}</p>
          </div>
          <ul className="cruci-previa-filas">
            {ayudasPrevia.map((texto) => (
              <li key={texto} className="cruci-previa-fila">
                <span>{texto}</span>
                <span className="cruci-previa-pedir">{t("cr_pedir")}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
