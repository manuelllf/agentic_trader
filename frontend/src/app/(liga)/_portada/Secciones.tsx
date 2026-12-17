"use client";

// Secciones de la portada (maqueta v31): hero con garantías, banda de cifras, tres referencias de la casa,
// semana de la casa, boletín, suscripción y crucigrama críptico.

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import TurnstileWidget from "@/components/TurnstileWidget";
import type { EstadoCriptico } from "@/lib/criptico/estado";
import type { CasaSemana, SemanaDemo } from "@/lib/liga/portada";
import { ESTRATEGIAS_CASA } from "../estrategias/casas";
import { Boton } from "../_ui/Boton";
import { CASA } from "../_ui/casa";
import { hrefPublico } from "../_ui/enlacesPublicos";
import { EST_EJEMPLO, SP_EJEMPLO, type Lienzo } from "./curvas";
import { Horquilla } from "./Horquilla";
import {
  diaMes, diaMesCorto, miles, porcentaje, porcentajeSinSigno, puntosPorcentuales, tramo, type Idioma,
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

const TOTAL_DEFECTO = 5692;

export function Hero({ total, idioma }: { total: number | null; idioma: Idioma }) {
  const t = useTranslations();
  return (
    <section className="hero-portada">
      <div className="contenedor hero-grid">
        <div className="hero-texto">
          <h1>{t("portada_promesa")}<span className="punto">.</span></h1>
          <p className="bajada">
            {total ? t("portada_promesa_sub", { total: miles(total, idioma) }) : t("portada_promesa_sub_sin_datos")}
          </p>
          <div className="acciones">
            <a className="btn pri" href="#tu-idea">{t("portada_cta_probar")}</a>
            <Link className="btn" href={hrefPublico("/estrategias", idioma)}>{t("portada_cta_estrategias")}</Link>
          </div>
          <ul className="garantias" aria-label={t("portada_garantias_aria")}>
            <li><Icono nombre="check" />{t("portada_garantia_banco")}</li>
            <li><Icono nombre="check" />{t("portada_garantia_tarjeta")}</li>
            <li><Icono nombre="check" />{t("portada_garantia_dinero")}</li>
          </ul>
        </div>

        <div className="hero-visual" aria-hidden="true">
          <div className="mock">
            <p className="mock-pie">{t("portada_ejemplo_etiqueta")}</p>
            <div className="mock-cab">
              <span className="tile"><Icono nombre="idea" /></span>
              <div>
                <b>{t("builder_style_calidad_titulo")}</b>
                <small>{t("portada_mock_empresas", { n: 5 })}</small>
              </div>
            </div>
            <div className="cuadro-resultado-cifras">
              <div><small>{t("portada_mock_rentabilidad")}</small><b className="cifra pos">{porcentaje(12.4, idioma)}</b></div>
              <div><small>{t("portada_mock_riesgo")}</small><b className="cifra">{porcentajeSinSigno(11.8, idioma)}</b></div>
              <div><small>{t("portada_mock_alfa")}</small><b className="cifra pos">{puntosPorcentuales(3.1, idioma)}</b></div>
            </div>
            <Horquilla estrategia={EST_EJEMPLO.calidad} sp={SP_EJEMPLO} lienzo={LIENZO_HERO}
              etiqueta={t("portada_mock_grafico_aria")} />
            <div className="mock-leyenda">
              <span><i className="est" />{t("portada_mock_estrategia")}</span>
              <span><i className="sp" />S&amp;P 500</span>
              <span><i className="alfa-i" />{t("portada_mock_alfa")}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Banda({ total, idioma }: { total: number | null; idioma: Idioma }) {
  const t = useTranslations();
  return (
    <section className="banda" aria-label="Vennett">
      <div className="contenedor banda-grid">
        <div><b className="cifra">{miles(total ?? TOTAL_DEFECTO, idioma)}</b><span>{t("portada_banda_empresas")}</span></div>
        <div><b className="cifra">7</b><span>{t("portada_banda_estilos")}</span></div>
        <div><b className="cifra">3</b><span>{t("portada_banda_casa")}</span></div>
      </div>
    </section>
  );
}


const EJEMPLO_CASA = {
  alpha: { icono: "agente" as const, rent: 14.2, alfa: 4.9, delante: true },
  omega: { icono: "caida" as const, rent: 9.9, alfa: 0.6, delante: true },
  lambda: { icono: "nota" as const, rent: 8.2, alfa: -1.1, delante: false },
};

// Las tres miniaturas comparten escala: a más rentabilidad, más arriba termina la línea.
const LIENZO_HERO: Lienzo = { ancho: 320, alto: 130, margen: 12, maximo: 13 };
const LIENZO_MINI: Lienzo = { ancho: 120, alto: 44, margen: 5, maximo: 14.2 };

export function ReferenciasCasa({ idioma }: { idioma: Idioma }) {
  const t = useTranslations();
  return (
    <section className="seccion" aria-labelledby="casa-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <h2 id="casa-t">{t("portada_casa_titulo")}<span className="punto">.</span></h2>
          <p className="bajada">{t("portada_casa_bajada")}</p>
        </div>

        <div className="filas-casa">
          {ESTRATEGIAS_CASA.map((e) => {
            const ej = EJEMPLO_CASA[e.clave];
            return (
              <Link key={e.slug} className="fila-casa" href={hrefPublico(`/estrategias/${e.slug}`, idioma)}>
                <span className="tile"><Icono nombre={ej.icono} /></span>
                <span className="fc-texto">
                  <b>{CASA[e.clave].nombre}</b>
                  <small className="fc-ver">{t("portada_casa_ver")} →</small>
                </span>
                <span className="fc-cifras">
                  <b className="cifra">{porcentaje(ej.rent, idioma)}</b>
                  <small className={ej.alfa >= 0 ? "pos-v" : "neg-v"}>
                    {t("portada_casa_alfa", { valor: puntosPorcentuales(ej.alfa, idioma) })}
                  </small>
                </span>
                <span className="fc-mini" aria-hidden="true">
                  <Horquilla className="horquilla-mini" estrategia={EST_EJEMPLO[e.clave]} sp={SP_EJEMPLO}
                    lienzo={LIENZO_MINI} delante={ej.delante} id={e.clave} />
                </span>
              </Link>
            );
          })}
        </div>

        <p className="nota nota-casa">
          {t("portada_casa_nota", { sp: porcentaje(9.3, idioma) })}{" "}
          <Link href={hrefPublico("/liga", idioma)}>{t("portada_casa_clasificacion")}</Link>
        </p>
      </div>
    </section>
  );
}

const SEMANA_EJEMPLO: SemanaDemo = {
  dia_inicio: "2026-12-07",
  dia_fin: "2026-12-11",
  sp: 1.2,
  casa: [
    { casa: "alpha", rentabilidad: 1.8, dif_sp: 0.6, puntos: 3 },
    { casa: "omega", rentabilidad: 0.3, dif_sp: -0.9, puntos: 0 },
    { casa: "lambda", rentabilidad: -0.2, dif_sp: -1.4, puntos: 0 },
  ],
};

const ORDEN_CASA: Record<CasaSemana["casa"], number> = { alpha: 0, omega: 1, lambda: 2 };

export function Semana({ semana, idioma }: { semana: SemanaDemo | null; idioma: Idioma }) {
  const t = useTranslations();
  const esEjemplo = !semana;
  const datos = semana ?? SEMANA_EJEMPLO;
  const filas = [...datos.casa].sort((a, b) => ORDEN_CASA[a.casa] - ORDEN_CASA[b.casa]);
  const ganan = filas.filter((c) => (c.dif_sp ?? 0) > 0).length;
  const fechas = esEjemplo
    ? { desde: t("portada_semana_ejemplo_desde"), hasta: t("portada_semana_ejemplo_hasta") }
    : tramo(datos.dia_inicio, datos.dia_fin, idioma);
  const num = (c: ReactNode) => <span className="num-d">{c}</span>;

  return (
    <section className="seccion" id="semana" aria-labelledby="semana-t">
      <div className="contenedor columna-texto">
        <h2 id="semana-t">{t("portada_semana_titulo", { n: ganan })}</h2>
        {datos.sp !== null && (
          <p className="bajada">
            {t.rich(datos.sp < 0 ? "portada_semana_bajada_cae" : "portada_semana_bajada_sube", {
              sp: porcentajeSinSigno(datos.sp, idioma), desde: fechas.desde, hasta: fechas.hasta, num,
            })}
          </p>
        )}
        <ul className="filas-dato">
          {filas.map((c) => (
            <li key={c.casa}>
              <div className="fila-dato">
                <span>{CASA[c.casa].nombre}</span>
                <b className="cifra">
                  {t("portada_semana_fila", {
                    rent: c.rentabilidad === null ? "-" : porcentaje(c.rentabilidad, idioma),
                    alfa: c.dif_sp === null ? "-" : puntosPorcentuales(c.dif_sp, idioma),
                  })}
                </b>
              </div>
            </li>
          ))}
        </ul>
        <p className="nota">{t(esEjemplo ? "portada_semana_nota_ejemplo" : "portada_semana_nota_real")}</p>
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
        <Link className="linea-semana-mas" href={hrefPublico("/como-funciona", idioma)}>
          {t("portada_liga_como")} →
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
            <Link key={a.slug} className="tarjeta art" href={`${prefijo}/blog/${a.slug}`}>
              <time className="nota" dateTime={a.publicado_en.slice(0, 10)}>{diaMesCorto(a.publicado_en, idioma)}</time>
              <h3>{a.titulo}</h3>
              <span className="enlace-texto">{t("portada_boletin_leer")}</span>
            </Link>
          ))}
        </div>
        <p className="blog-ver-todo">
          <Link className="btn" href={hrefPublico("/blog", idioma)}>{t("portada_boletin_ver_todo")}</Link>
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
            <Link className="btn pri" href={hrefPublico("/criptico", idioma)}>{t("portada_ir_crucigrama")}</Link>
            <Link className="btn" href={hrefPublico("/criptico/archivo", idioma)}>{t("portada_mas_crucigramas")}</Link>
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
