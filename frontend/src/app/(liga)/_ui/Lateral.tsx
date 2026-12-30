"use client";

import { Suspense, useEffect, useRef, useSyncExternalStore, type MouseEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { normalizeLocale } from "@/i18n/locale";
import { useSesion } from "../_sesion/SesionContext";
import { Campana } from "../_avisos/Campana";
import { useCacheLectura } from "@/lib/liga/cache";
import { guardarVolver, leerVolver } from "@/lib/liga/volver";
import { precargarFicha } from "@/lib/liga/ficha";
import { CLAVE_BARRA as CLAVE_BARRA_DESDE_TEMA } from "@/lib/temaRuta";
import type { JornadaDetalle, Portada } from "@/lib/liga/api";
import { signo } from "@vennett/liga-dominio";
import { Escudo } from "./Escudo";
import { EstadoPendiente } from "./EstadoEnlace";
import { TRAZOS_MARCA } from "./Marca";
import { PESTANAS, activaEn, etiquetaDe, useNavegacionLiga } from "./navegacionLiga";
import { claseDe } from "../liga/ListaRanking";
import { misDeLaJornada } from "./misDeLaJornada";
import "./lateral.css";

// Barra contraída o abierta: se recuerda en localStorage y se avisa a quien la pinta en esta pestaña.
// Si el almacenamiento falla al guardar, la memoria manda en esta pestaña: sin ella el botón alternaría contra el estado guardado y nunca abriría.
const CLAVE_BARRA = CLAVE_BARRA_DESDE_TEMA;
const oyentesBarra = new Set<() => void>();
let memoriaBarra: boolean | null = null;

function barraContraida(): boolean {
  if (memoriaBarra !== null) return memoriaBarra;
  try { return localStorage.getItem(CLAVE_BARRA) === "contraida"; } catch { return false; }
}

function suscribirBarra(avisar: () => void): () => void {
  oyentesBarra.add(avisar);
  return () => { oyentesBarra.delete(avisar); };
}

/** Solo pruebas: cada una debe poder leer el almacenamiento sin la memoria de la anterior. */
export function reiniciarBarraParaPruebas(): void {
  memoriaBarra = null;
}

function anotarBarra(contraida: boolean): void {
  memoriaBarra = contraida;
  try { localStorage.setItem(CLAVE_BARRA, contraida ? "contraida" : "abierta"); } catch {}
  oyentesBarra.forEach((avisar) => avisar());
}

function Icono({ d, clase }: { d: React.ReactNode; clase?: string }) {
  return (
    <svg className={clase} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  );
}

const ICONO_PANEL = (
  <>
    <path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.6 7.5 9.5 4.4-1.9 7.5-5.1 7.5-9.5V6Z" /><path d="m9 12 2.2 2.2L15.5 10" />
  </>
);
const ICONO_SALIR = (
  <>
    <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10" /><path d="M15 8l4 4-4 4M19 12H9" />
  </>
);
const ICONO_ENTRAR = (
  <>
    <circle cx="12" cy="8" r="3.6" /><path d="M5 20c.6-3.6 3.5-5.6 7-5.6s6.4 2 7 5.6" />
  </>
);
const ICONO_BARRA = (
  <>
    <rect x="3.5" y="5" width="17" height="14" rx="3" /><path d="M9.5 5v14" />
  </>
);
const ICONO_MAS = <path d="M5 12h14M13 6l6 6-6 6" />;

function LateralInterno() {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const { ruta, busqueda, hrefDe, origenFicha, alAcercar, alClicar, pendienteDe } = useNavegacionLiga();
  const { estado, yo, cerrarSesion } = useSesion();
  const panel = yo?.aal2 ? "/admin" : "/cuenta/verificacion?next=/admin";
  const contraida = useSyncExternalStore(suscribirBarra, barraContraida, () => false);
  const globoRef = useRef<HTMLSpanElement>(null);
  const centroRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (barraContraida()) document.documentElement.dataset.barra = "contraida";
    else delete document.documentElement.dataset.barra;
    // Sin `barra-listo` no hay transición: la primera carga contraída no se anima desde abierta.
    const fotograma = requestAnimationFrame(() => document.documentElement.classList.add("barra-listo"));
    return () => {
      cancelAnimationFrame(fotograma);
      delete document.documentElement.dataset.barra;
      document.documentElement.classList.remove("barra-listo");
    };
  }, []);

  const ocultarGlobo = () => { globoRef.current?.removeAttribute("data-visible"); };

  useEffect(() => {
    const alDesplazar = () => ocultarGlobo();
    const alTecla = (evento: KeyboardEvent) => { if (evento.key === "Escape") ocultarGlobo(); };
    window.addEventListener("scroll", alDesplazar, { passive: true });
    window.addEventListener("keydown", alTecla);
    return () => {
      window.removeEventListener("scroll", alDesplazar);
      window.removeEventListener("keydown", alTecla);
    };
  }, []);

  // El scroll del centro no burbujea hasta la ventana: se escucha en el propio centro.
  useEffect(() => {
    const centro = centroRef.current;
    if (!centro) return;
    const alDesplazarCentro = () => ocultarGlobo();
    centro.addEventListener("scroll", alDesplazarCentro, { passive: true });
    return () => centro.removeEventListener("scroll", alDesplazarCentro);
  }, []);

  const alternar = () => {
    const siguiente = !contraida;
    anotarBarra(siguiente);
    if (siguiente) document.documentElement.dataset.barra = "contraida";
    else delete document.documentElement.dataset.barra;
    ocultarGlobo();
  };

  // El globo nombra el icono: contraído siempre; abierto, solo en el botón de alternar.
  const mostrarGlobo = (evento: MouseEvent | React.FocusEvent) => {
    const destino = (evento.target as Element).closest?.("[data-globo]");
    if (!destino) return;
    if (!contraida && !destino.hasAttribute("data-siempre")) return;
    if (evento.type === "focus") {
      let visible = false;
      try { visible = destino.matches(":focus-visible"); } catch { visible = true; }
      if (!visible) return;
    }
    const globo = globoRef.current;
    if (!globo) return;
    const caja = destino.getBoundingClientRect();
    globo.textContent = destino.getAttribute("data-globo");
    globo.style.left = `${caja.right + 10}px`;
    globo.style.top = `${caja.top + caja.height / 2}px`;
    globo.setAttribute("data-visible", "");
  };

  // La jornada sale solo de la caché que Liga y Mías ya cargaron: aquí no se pide nada.
  const portada = useCacheLectura<Portada | string>("portada");
  const idEnJuego = portada && typeof portada === "object" ? portada.en_juego?.id ?? null : null;
  const jornada = useCacheLectura<JornadaDetalle | string>(idEnJuego != null ? `jornada:${idEnJuego}` : null);
  const bloque = estado === "dentro" ? misDeLaJornada(portada, jornada, yo?.alias) : null;
  const idFicha = ruta?.startsWith("/ficha") ? ruta.split("/")[2] ?? null : null;
  const fichaEsMia = !!idFicha && !!bloque?.filas.slice(0, 5).some((f) => f.id === idFicha);

  const pestana = (p: (typeof PESTANAS)[number]) => {
    const activa = !fichaEsMia && activaEn(p.clave, ruta, origenFicha);
    const destino = hrefDe(p.clave, p.href);
    const etiqueta = t(etiquetaDe(p.clave, ruta));
    return (
      <Link key={p.clave} href={destino} prefetch={false}
        className={`rl-fila${p.clave === "crear" ? " rl-crear" : ""}`}
        aria-current={activa ? "page" : undefined}
        data-globo={etiqueta}
        onMouseEnter={alAcercar(p.clave, destino)} onFocus={alAcercar(p.clave, destino)}
        onTouchStart={alAcercar(p.clave, destino)}
        onClick={alClicar(destino, activa)}>
        {activa && <span className="rl-pastilla" aria-hidden="true" />}
        <svg className="rl-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {p.icono}
        </svg>
        <span className="rl-txt">{etiqueta}</span>
        <EstadoPendiente texto={etiqueta} pendiente={pendienteDe(destino)} />
      </Link>
    );
  };

  const crear = PESTANAS.find((p) => p.clave === "crear")!;
  const secciones = PESTANAS.filter((p) => p.clave === "liga" || p.clave === "privadas" || p.clave === "mias");
  const cuentaPestana = PESTANAS.find((p) => p.clave === "cuenta")!;

  // La vuelta es donde estabas: misma página y misma búsqueda; desde una ficha, la suya guardada.
  // Una ficha abierta directa no tiene vuelta guardada: su pareja por defecto es Liga con /liga.
  const volverDeFicha = idFicha ? leerVolver(idFicha) : null;
  const rutaVolver = volverDeFicha?.ruta
    ?? (idFicha ? "/liga" : (busqueda ? `${ruta ?? "/liga"}?${busqueda}` : (ruta ?? "/liga")));
  const textoVolver = volverDeFicha?.texto
    ?? (idFicha ? t("common_liga")
      : ruta?.startsWith("/mias") ? t("common_mias")
      : ruta?.startsWith("/privadas") ? t("common_privadas")
      : ruta?.startsWith("/cuenta") ? t("common_cuenta")
      : ruta?.startsWith("/crear") ? t("common_crear")
      : t("common_liga"));

  return (
    <>
      <nav className="rl" aria-label={t("common_secciones")}
        onMouseOver={mostrarGlobo} onFocus={mostrarGlobo}
        onMouseOut={ocultarGlobo} onBlur={ocultarGlobo}>
        <div className="rl-marca">
          {/* Una sola palabra: contraída se desplaza y se apagan las letras, quedan las dos velas. */}
          <svg className="rl-palabra" viewBox="-2 38 999 210" role="img" aria-label="Vennett" focusable="false">
            <path className="rl-letras" d={TRAZOS_MARCA[0]} fill="currentColor" />
            <path d={TRAZOS_MARCA[1]} fill="currentColor" />
            <path d={TRAZOS_MARCA[2]} style={{ fill: "var(--accent, #0B6E68)" }} />
          </svg>
          <button type="button" className="rl-alternar" onClick={alternar}
            aria-label={t(contraida ? "common_barra_expandir" : "common_barra_contraer")}
            aria-expanded={!contraida} data-globo={t(contraida ? "common_barra_expandir" : "common_barra_contraer")} data-siempre>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {ICONO_BARRA}
            </svg>
          </button>
        </div>
        {pestana(crear)}
        <div className="rl-centro" ref={centroRef}>
          <div className="rl-lista">
            {secciones.map(pestana)}
          </div>
          {bloque && (
            <section className="rl-jornada" aria-label={t("lateral_jornada_aria", { n: bloque.numero })}>
              <p className="rl-jornada-cab" aria-hidden="true">
                <span>{t("app_liga_jornadas_aria", { numero: bloque.numero })}</span>
                <span>{t("league_modo_vs")}</span>
              </p>
              <ul className="rl-lista">
                {bloque.filas.slice(0, 5).map((f) => {
                  const activa = !!idFicha && f.id === idFicha;
                  const difTexto = f.dif == null ? "-" : signo(f.dif, 1, locale);
                  const claseDif = claseDe(f.dif);
                  return (
                    <li key={f.id ?? f.nombre}>
                      <Link href={f.id ? `/ficha/${f.id}` : "/ficha"} prefetch={false} className="rl-fila"
                        aria-current={activa ? "page" : undefined}
                        aria-label={`${f.nombre}, ${difTexto} ${t("league_modo_vs")}`}
                        data-globo={`${f.nombre}  ${difTexto}`}
                        onPointerEnter={() => { if (f.id) precargarFicha(f.id, { id: f.id, nombre: f.nombre, escudo: f.escudo, casa: f.casa, autor: yo?.alias ?? null, esDueno: true, difSp: f.dif }); }}
                        onPointerDown={() => { if (f.id) precargarFicha(f.id, { id: f.id, nombre: f.nombre, escudo: f.escudo, casa: f.casa, autor: yo?.alias ?? null, esDueno: true, difSp: f.dif }); }}
                        onFocus={() => { if (f.id) precargarFicha(f.id, { id: f.id, nombre: f.nombre, escudo: f.escudo, casa: f.casa, autor: yo?.alias ?? null, esDueno: true, difSp: f.dif }); }}
                        onClick={() => { if (f.id) guardarVolver(textoVolver, rutaVolver, f.id); }}>
                        {activa && <span className="rl-pastilla" aria-hidden="true" />}
                        <Escudo valor={f.escudo} casa={f.casa} baldosa tamano={24}
                          etiqueta={t("common_ranking_escudo", { name: f.nombre })} />
                        <span className="rl-txt">{f.nombre}</span>
                        <span className={`rl-dif${claseDif ? ` ${claseDif}` : ""}`}>{difTexto}</span>
                      </Link>
                    </li>
                  );
                })}
                {bloque.total > 5 && (
                  <li>
                    <Link href={hrefDe("mias", "/mias")} prefetch={false} className="rl-fila rl-mas"
                      data-globo={t("lateral_ver_todas", { n: bloque.total })}>
                      <Icono d={ICONO_MAS} clase="rl-ico" />
                      <span className="rl-txt">{t("lateral_ver_todas", { n: bloque.total })}</span>
                    </Link>
                  </li>
                )}
              </ul>
            </section>
          )}
        </div>
        <div className="rl-pie">
          {estado === "dentro" && (
            <>
              <Campana variante="lateral" />
              {yo?.admin && (
                <Link href={panel} prefetch={false} className="rl-fila"
                  data-globo={t("account_panel_control")}>
                  <Icono d={ICONO_PANEL} clase="rl-ico" />
                  <span className="rl-txt">{t("account_panel_control")}</span>
                </Link>
              )}
              <div className="rl-cuenta">
                {pestana(cuentaPestana)}
                <button type="button" className="rl-salir" onClick={() => cerrarSesion()}
                  aria-label={t("account_salir")} data-globo={t("account_salir")}>
                  <Icono d={ICONO_SALIR} />
                  <span className="rl-salir-txt">{t("account_salir")}</span>
                </button>
              </div>
            </>
          )}
          {estado !== "dentro" && (
            <>
              {pestana(cuentaPestana)}
              {estado === "fuera" && (
                <Link href="/entrar" className="rl-entrar" data-globo={t("account_entrar")}>
                  <Icono d={ICONO_ENTRAR} />
                  <span>{t("account_entrar")}</span>
                </Link>
              )}
            </>
          )}
        </div>
      </nav>
      <div className="rl-marco" aria-hidden="true" />
      <div className="rl-fin" aria-hidden="true" />
      <span className="rl-globo" aria-hidden="true" ref={globoRef} />
    </>
  );
}

/** Menú lateral de escritorio: se monta en los layouts de sección y solo se ve desde 1024 px. */
export function Lateral() {
  return (
    <Suspense fallback={null}>
      <LateralInterno />
    </Suspense>
  );
}
