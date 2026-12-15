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
            <svg className="horquilla" viewBox="0 0 320 130" preserveAspectRatio="none" role="img" aria-label={t("portada_mock_grafico_aria")}>
              <path className="area-adelante" d="M0.0 117.7 L24.6 108.5 L49.2 96.5 L73.8 85.4 L98.5 79.3 L123.1 76.8 L147.7 77.4 L172.3 48.8 L196.9 58.1 L221.5 47.6 L246.2 37.7 L270.8 28.4 L295.4 18.2 L320.0 12.3 L320.0 38.6 L295.4 42.6 L270.8 47.3 L246.2 60.4 L221.5 63.6 L196.9 68.2 L172.3 81.9 L147.7 77.4 L123.1 88.5 L98.5 90.6 L73.8 99.4 L49.2 100.7 L24.6 110.3 L0.0 117.7 Z" />
              <path className="sp" d="M0.0 117.7 Q0.0 117.7 12.3 114.0 Q24.6 110.3 36.9 105.5 Q49.2 100.7 61.5 100.0 Q73.8 99.4 86.2 95.0 Q98.5 90.6 110.8 89.5 Q123.1 88.5 135.4 82.9 Q147.7 77.4 160.0 79.6 Q172.3 81.9 184.6 75.0 Q196.9 68.2 209.2 65.9 Q221.5 63.6 233.8 62.0 Q246.2 60.4 258.5 53.9 Q270.8 47.3 283.1 45.0 Q295.4 42.6 307.7 40.6 L320.0 38.6" />
              <path className="est" d="M0.0 117.7 Q0.0 117.7 12.3 113.1 Q24.6 108.5 36.9 102.5 Q49.2 96.5 61.5 91.0 Q73.8 85.4 86.2 82.4 Q98.5 79.3 110.8 78.0 Q123.1 76.8 135.4 77.1 Q147.7 77.4 160.0 63.1 Q172.3 48.8 184.6 53.5 Q196.9 58.1 209.2 52.9 Q221.5 47.6 233.8 42.6 Q246.2 37.7 258.5 33.0 Q270.8 28.4 283.1 23.3 Q295.4 18.2 307.7 15.2 L320.0 12.3" />
            </svg>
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
  alpha: {
    icono: "agente" as const, rent: 14.2, alfa: 4.9, delante: true,
    area: "M0.0 35.1 L9.2 32.4 L18.5 29.4 L27.7 28.2 L36.9 26.0 L46.2 23.6 L55.4 23.8 L64.6 20.0 L73.8 17.6 L83.1 15.2 L92.3 15.6 L101.5 12.9 L110.8 11.1 L120.0 8.9 L120.0 17.9 L110.8 18.8 L101.5 19.8 L92.3 22.7 L83.1 23.4 L73.8 24.3 L64.6 27.3 L55.4 26.3 L46.2 28.7 L36.9 29.2 L27.7 31.1 L18.5 31.4 L9.2 33.5 L0.0 35.1 Z",
    sp: "M0.0 35.1 Q0.0 35.1 4.6 34.3 Q9.2 33.5 13.8 32.4 Q18.5 31.4 23.1 31.2 Q27.7 31.1 32.3 30.2 Q36.9 29.2 41.5 29.0 Q46.2 28.7 50.8 27.5 Q55.4 26.3 60.0 26.8 Q64.6 27.3 69.2 25.8 Q73.8 24.3 78.5 23.9 Q83.1 23.4 87.7 23.0 Q92.3 22.7 96.9 21.2 Q101.5 19.8 106.2 19.3 Q110.8 18.8 115.4 18.4 L120.0 17.9",
    est: "M0.0 35.1 Q0.0 35.1 4.6 33.8 Q9.2 32.4 13.8 30.9 Q18.5 29.4 23.1 28.8 Q27.7 28.2 32.3 27.1 Q36.9 26.0 41.5 24.8 Q46.2 23.6 50.8 23.7 Q55.4 23.8 60.0 21.9 Q64.6 20.0 69.2 18.8 Q73.8 17.6 78.5 16.4 Q83.1 15.2 87.7 15.4 Q92.3 15.6 96.9 14.3 Q101.5 12.9 106.2 12.0 Q110.8 11.1 115.4 10.0 L120.0 8.9",
  },
  omega: {
    icono: "caida" as const, rent: 9.9, alfa: 0.6, delante: true,
    area: "M0.0 34.7 L9.2 32.6 L18.5 31.1 L27.7 26.2 L36.9 27.4 L46.2 26.1 L55.4 21.0 L64.6 21.2 L73.8 16.1 L83.1 17.7 L92.3 13.1 L101.5 13.2 L110.8 10.9 L120.0 9.3 L120.0 10.8 L110.8 12.0 L101.5 14.9 L92.3 16.9 L83.1 16.0 L73.8 21.0 L64.6 22.9 L55.4 25.6 L46.2 26.3 L36.9 27.4 L27.7 28.7 L18.5 29.4 L9.2 32.0 L0.0 34.7 Z",
    sp: "M0.0 34.7 Q0.0 34.7 4.6 33.4 Q9.2 32.0 13.8 30.7 Q18.5 29.4 23.1 29.1 Q27.7 28.7 32.3 28.1 Q36.9 27.4 41.5 26.9 Q46.2 26.3 50.8 26.0 Q55.4 25.6 60.0 24.3 Q64.6 22.9 69.2 21.9 Q73.8 21.0 78.5 18.5 Q83.1 16.0 87.7 16.4 Q92.3 16.9 96.9 15.9 Q101.5 14.9 106.2 13.4 Q110.8 12.0 115.4 11.4 L120.0 10.8",
    est: "M0.0 34.7 Q0.0 34.7 4.6 33.7 Q9.2 32.6 13.8 31.8 Q18.5 31.1 23.1 28.6 Q27.7 26.2 32.3 26.8 Q36.9 27.4 41.5 26.7 Q46.2 26.1 50.8 23.6 Q55.4 21.0 60.0 21.1 Q64.6 21.2 69.2 18.6 Q73.8 16.1 78.5 16.9 Q83.1 17.7 87.7 15.4 Q92.3 13.1 96.9 13.2 Q101.5 13.2 106.2 12.1 Q110.8 10.9 115.4 10.1 L120.0 9.3",
  },
  lambda: {
    icono: "nota" as const, rent: 8.2, alfa: -1.1, delante: false,
    area: "M0.0 34.6 L9.2 32.3 L18.5 29.8 L27.7 29.4 L36.9 26.2 L46.2 23.0 L55.4 20.8 L64.6 24.0 L73.8 19.4 L83.1 18.1 L92.3 17.0 L101.5 14.4 L110.8 13.9 L120.0 12.3 L120.0 9.4 L110.8 10.9 L101.5 13.0 L92.3 15.2 L83.1 14.2 L73.8 20.2 L64.6 18.0 L55.4 19.9 L46.2 26.6 L36.9 24.4 L27.7 26.3 L18.5 31.1 L9.2 31.7 L0.0 34.6 Z",
    sp: "M0.0 34.6 Q0.0 34.6 4.6 33.1 Q9.2 31.7 13.8 31.4 Q18.5 31.1 23.1 28.7 Q27.7 26.3 32.3 25.3 Q36.9 24.4 41.5 25.5 Q46.2 26.6 50.8 23.2 Q55.4 19.9 60.0 18.9 Q64.6 18.0 69.2 19.1 Q73.8 20.2 78.5 17.2 Q83.1 14.2 87.7 14.7 Q92.3 15.2 96.9 14.1 Q101.5 13.0 106.2 12.0 Q110.8 10.9 115.4 10.1 L120.0 9.4",
    est: "M0.0 34.6 Q0.0 34.6 4.6 33.5 Q9.2 32.3 13.8 31.0 Q18.5 29.8 23.1 29.6 Q27.7 29.4 32.3 27.8 Q36.9 26.2 41.5 24.6 Q46.2 23.0 50.8 21.9 Q55.4 20.8 60.0 22.4 Q64.6 24.0 69.2 21.7 Q73.8 19.4 78.5 18.7 Q83.1 18.1 87.7 17.6 Q92.3 17.0 96.9 15.7 Q101.5 14.4 106.2 14.1 Q110.8 13.9 115.4 13.1 L120.0 12.3",
  },
};

export function ReferenciasCasa({ idioma }: { idioma: Idioma }) {
  const t = useTranslations();
  return (
    <section className="seccion" aria-labelledby="casa-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <span className="ceja">{t("portada_casa_ceja")}</span>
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
                  <svg className="horquilla horquilla-mini" viewBox="0 0 120 44" preserveAspectRatio="none">
                    {!ej.delante && (
                      <pattern id={`rayado-${e.clave}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                        <rect width="5" height="5" fill="none" />
                        <line x1="0" y1="0" x2="0" y2="5" className="rayas" />
                      </pattern>
                    )}
                    <path className={ej.delante ? "area-adelante" : "area-detras"}
                      style={ej.delante ? undefined : { fill: `url(#rayado-${e.clave})` }} d={ej.area} />
                    <path className="sp" d={ej.sp} />
                    <path className="est" d={ej.est} />
                  </svg>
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
    <section className="seccion sand" id="semana" aria-labelledby="semana-t">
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

export function BoletinPortadaSeccion({ articulos, idioma }: { articulos: ArticuloPortada[]; idioma: Idioma }) {
  const t = useTranslations();
  const prefijo = idioma === "en" ? "/en" : "";
  return (
    <section className="seccion blog-portada" id="blog" aria-labelledby="blog-t">
      <div className="contenedor">
        <div className="cab-seccion">
          <span className="ceja">{t("portada_boletin_ceja")}</span>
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
  const bajada = hoy
    ? t("portada_cruci_bajada", { numero: hoy.numero, nivel: t(`hoy_nivel_${hoy.nivel}`) })
    : t("portada_cruci_proximo", { fecha: criptico.tipo === "proximo" ? diaMes(criptico.fecha, idioma) : "" });

  return (
    <section className="seccion" id="crucigrama" aria-labelledby="cruci-t">
      <div className="contenedor columna-texto">
        <div className="cab-seccion">
          <span className="ceja">{t("portada_cruci_ceja")}</span>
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
    </section>
  );
}
