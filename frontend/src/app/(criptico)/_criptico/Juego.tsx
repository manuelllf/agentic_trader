"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useMontado } from "@/lib/montado";
import * as api from "@/lib/criptico/api";
import { fechaDeNumero, resueltoLocal } from "@/lib/criptico/archivo";
import { normalizar } from "@/lib/criptico/letras";
import { textoDePista } from "@/lib/criptico/pista";
import { bienvenidaVista, borrar, cargarPartida, escribir, guardarBienvenida, guardarPartida, nuevaPartida } from "@/lib/criptico/partida";
import type { Partida } from "@/lib/criptico/partida";
import { reloj, segundosHastaMedianoche } from "@/lib/criptico/reloj";
import type { Acertijo, Ayuda, Detalle, Textos } from "@/lib/criptico/tipos";
import { Pista } from "./Pista";
import Ayudas from "./Ayudas";
import Teclado from "./Teclado";
import Resultado from "./Resultado";
import Gancho from "./Gancho";
import Archivo, { useIndice } from "./Archivo";
import Cabecera from "./Cabecera";
import HojaBienvenida from "./HojaBienvenida";
import { useHojaAtras } from "./hoja-atras";
import SolucionGuardada from "./SolucionGuardada";
import Suscripcion from "./Suscripcion";
import { ruta, rutaArchivo, traductor } from "./textos";

export const MOVIL_QUERY = "(max-width: 767px), (pointer: coarse)";

// `detalle` solo llega en los días pasados: es lo que se enseña, plegado, a quien aún no ha resuelto el acertijo.
export default function Juego({ acertijo: a, textos, ultimoNumero = a.numero, detalle }: {
  acertijo: Acertijo; textos: Textos; ultimoNumero?: number; detalle?: Detalle;
}) {
  const t = useMemo(() => traductor(a.idioma, textos), [a.idioma, textos]);
  const [partida, setPartida] = useState<Partida>(() => nuevaPartida(a.longitud));
  const actual = useRef(partida);
  const [listo, setListo] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [mensaje, setMensaje] = useState("");
  const [temblor, setTemblor] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const bloqueo = useRef(false);
  const [bienvenida, setBienvenida] = useState(false);
  const [teclado, setTeclado] = useState(false);
  const indice = useIndice(a.idioma);
  const [cuenta, setCuenta] = useState("");
  const empezar = useRef<HTMLButtonElement>(null);
  const cabAyuda = useRef<HTMLButtonElement>(null);

  const actualizar = useCallback((p: Partida) => {
    actual.current = p; setPartida(p); guardarPartida(a, p);
  }, [a]);

  // La partida guardada es del navegador: se carga una vez, ya montado, durante el render (antes del primer pintado útil).
  const montado = useMontado();
  const claveA = `${a.idioma}:${a.numero}:${a.longitud}`;
  const [cargadaDe, setCargadaDe] = useState<string | null>(null);
  if (montado && cargadaDe !== claveA) {
    setCargadaDe(claveA);
    const p = cargarPartida(a);
    setPartida(p);
    const inicio = p.letras.findIndex((l, i) => !l && !(i === 0 && p.ayudas.includes("letra")));
    setCursor(inicio < 0 ? p.letras.length - 1 : inicio);
    setListo(true);
    if (window.matchMedia(MOVIL_QUERY).matches && !bienvenidaVista()) setBienvenida(true);
  }
  useEffect(() => { actual.current = partida; }, [partida]);

  useEffect(() => {
    const tick = () => setCuenta(reloj(segundosHastaMedianoche()));
    tick(); const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!bienvenida) return;
    const previo = document.activeElement;
    const ayuda = cabAyuda.current;
    empezar.current?.focus();
    return () => { if (previo instanceof HTMLElement && previo !== document.body) previo.focus(); else ayuda?.focus(); };
  }, [bienvenida]);

  const cerrarBienvenida = useCallback(() => { guardarBienvenida(); setBienvenida(false); }, []);
  useHojaAtras(bienvenida, cerrarBienvenida);
  const editar = useCallback((letra: string) => {
    if (!listo || bloqueo.current || bienvenida) return;
    const p = actual.current;
    const i = cursor === 0 && p.ayudas.includes("letra") ? 1 : cursor;
    const siguiente = escribir(p, i, letra, a.idioma);
    if (siguiente === p) return;
    actualizar(siguiente); setCursor(Math.min(i + 1, a.longitud - 1)); setMensaje("");
  }, [listo, bienvenida, cursor, a.idioma, a.longitud, actualizar]);

  const retroceso = useCallback(() => {
    if (!listo || bloqueo.current || bienvenida) return;
    const siguiente = borrar(actual.current, cursor);
    actualizar(siguiente.partida); setCursor(siguiente.indice); setMensaje("");
  }, [listo, bienvenida, cursor, actualizar]);

  const terminar = useCallback((detalle: Detalle, resultado: "resuelto" | "solucion") => {
    const p = actual.current;
    actualizar({ ...p, detalle, resultado, letras: [...normalizar(detalle.respuesta)], registrado: true });
    setMensaje("");
  }, [actualizar]);

  const comprobar = useCallback(async () => {
    const p = actual.current;
    if (!listo || bloqueo.current || bienvenida || p.resultado !== "jugando") return;
    if (p.letras.some(l => !l)) { setMensaje(t("cr_faltan")); return; }
    bloqueo.current = true; setOcupado(true); setMensaje("");
    try {
      const respuesta = await api.comprobar(a.id, p.letras.join(""));
      if (respuesta.correcta && respuesta.detalle) {
        terminar(respuesta.detalle, "resuelto");
        if (!p.registrado) await api.resuelto(a.id, p.ayudas.length);
      } else { setMensaje(t("cr_todavia")); setTemblor(n => n + 1); }
    } catch { setMensaje(t("cr_error")); }
    finally { bloqueo.current = false; setOcupado(false); }
  }, [a.id, bienvenida, listo, t, terminar]);

  async function pedir(tipo: Ayuda) {
    const p = actual.current;
    if (!listo || bloqueo.current || bienvenida || p.resultado !== "jugando" || p.ayudas.includes(tipo)) return;
    bloqueo.current = true; setOcupado(true); setMensaje("");
    try {
      const letras = [...p.letras];
      if (tipo === "letra") letras[0] = normalizar((await api.letra(a.id)).letra);
      actualizar({ ...p, letras, ayudas: [...p.ayudas, tipo] });
      if (tipo === "letra") setCursor(Math.min(1, a.longitud - 1));
    } catch { setMensaje(t("cr_error")); }
    finally { bloqueo.current = false; setOcupado(false); }
  }

  async function verSolucion() {
    const p = actual.current;
    if (!listo || bloqueo.current || bienvenida || p.resultado !== "jugando") return;
    bloqueo.current = true; setOcupado(true); setMensaje("");
    try { terminar((await api.solucion(a.id, p.ayudas.length)).detalle, "solucion"); }
    catch { setMensaje(t("cr_error")); }
    finally { bloqueo.current = false; setOcupado(false); }
  }

  useEffect(() => {
    function pulsar(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (bienvenida) {
        if (e.key === "Tab") { e.preventDefault(); empezar.current?.focus(); }
        if (e.key === "Escape") cerrarBienvenida();
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (e.key === "Enter") {
        if (target?.closest("a, button:not([data-casilla])")) return;
        e.preventDefault(); void comprobar();
      } else if (e.key === "Backspace") { e.preventDefault(); retroceso(); }
      else if (e.key.length === 1) editar(e.key);
    }
    document.addEventListener("keydown", pulsar);
    return () => document.removeEventListener("keydown", pulsar);
  }, [bienvenida, cerrarBienvenida, comprobar, editar, retroceso]);

  const recientes = useMemo(() => {
    if (indice && indice.length > 0) return [...indice].sort((x, y) => y.numero - x.numero).slice(0, 5);
    return Array.from({ length: Math.min(5, ultimoNumero) }, (_, i) => ultimoNumero - i);
  }, [indice, ultimoNumero]);
  const hacia = (numero: number) => (numero === ultimoNumero ? ruta(a.idioma) : `${ruta(a.idioma)}/${numero}`);
  const fechaCorta = (dia: string) => new Intl.DateTimeFormat(a.idioma, { day: "numeric", month: "short", timeZone: "Europe/Madrid" })
    .format(new Date(`${dia.slice(0, 10)}T12:00:00Z`));

  const terminado = partida.resultado !== "jugando";
  return <main className={`cr-app${terminado ? " cr-terminado" : ""}${teclado && !terminado ? " cr-con-teclado" : ""}`} lang={a.idioma}>
    <div className="cr-scroll" inert={bienvenida}>
      <div className="cr-cab-pagina">
        <h1 className="cr-h1-juego">{t("cr_titulo")}</h1>
        <Cabecera idioma={a.idioma} t={t} actual="juego" alAyuda={() => setBienvenida(true)} refAyuda={cabAyuda} />
      </div>
      <div className="cr-cuerpo">
        <div className="cr-principal">
          <Archivo idioma={a.idioma} actual={a.numero} ultimo={ultimoNumero} fecha={a.fecha} indice={indice} t={t} />
          <div className="cr-encabezado"><p className="cr-meta">{t("cr_numero", { n: a.numero })}</p><span className="cr-nivel">{t(`cr_${a.nivel}`)}</span></div>
          <p className="cr-pista"><Pista segmentos={a.pista} ayudas={partida.ayudas} completa={terminado} /> <span className="cr-enum">({a.longitud})</span></p>
          <div key={temblor} className={`cr-casillas${temblor ? " cr-mal" : ""}`} style={{ "--casillas": a.longitud } as CSSProperties}>
            {partida.letras.map((l, i) => <button type="button" key={i} data-casilla
              className={`cr-casilla${terminado ? " bien" : partida.ayudas.includes("letra") && i === 0 ? " fija" : i === cursor ? " activa" : ""}`}
              disabled={!listo || terminado || ocupado || (i === 0 && partida.ayudas.includes("letra"))}
              onClick={() => { setCursor(i); setTeclado(true); }} aria-label={t("cr_casilla", { n: i + 1, total: a.longitud,
                fija: i === 0 && partida.ayudas.includes("letra") ? t("cr_fija") : "" })}>{l}</button>)}
          </div>
          <p role="status" className="cr-mensaje">{mensaje}</p>
          {terminado && partida.detalle ? <Resultado acertijo={a} partida={partida} detalle={partida.detalle} t={t} /> : <>
            <div className="cr-acciones-esc"><button type="button" className="btn pri" disabled={!listo || ocupado} onClick={() => void comprobar()}>{t("cr_comprobar")}</button><p>{t("cr_fisico")}</p></div>
            {detalle && <SolucionGuardada acertijo={a} detalle={detalle} t={t} />}
          </>}
        </div>
        <aside className="cr-lateral">
          {terminado ? <div className="cr-solo-esc">
            <Ayudas acertijo={a} usadas={partida.ayudas} pedir={() => {}} verSolucion={() => {}} ocupado mostrarSolucion={false} t={t} />
          </div> : <Ayudas acertijo={a} usadas={partida.ayudas} pedir={tipo => void pedir(tipo)} verSolucion={() => void verSolucion()} ocupado={!listo || ocupado} t={t} />}
          {terminado && partida.detalle && <Gancho detalle={partida.detalle} t={t} />}
          <Suscripcion idioma={a.idioma} t={t} />
          <p className="cr-proximo">{t("cr_proximo")} <span className="cr-cuenta">{cuenta}</span></p>
          {recientes.length > 0 && <section className="cr-bloque cr-recientes" aria-label={t("cr_archivo")}>
            <div className="cr-encabezado">
              <h2>{t("cr_archivo")}</h2>
              <Link prefetch={false} className="cr-enlace" href={rutaArchivo(a.idioma)}>{t("cr_archivo_titulo")}</Link>
            </div>
            <ul className="cr-lista-recientes">
              {recientes.map(item => {
                const numero = typeof item === "number" ? item : item.numero;
                const dia = typeof item === "number" ? fechaDeNumero(a.fecha, a.numero, numero) : item.fecha;
                const hecho = montado && resueltoLocal(a.idioma, numero);
                return <li key={numero}>
                  <Link prefetch={false} href={hacia(numero)} aria-current={numero === a.numero ? "page" : undefined}>
                    <span className="cr-rec-num">{t("cr_numero", { n: numero })}</span>
                    <span className="cr-rec-pista">{typeof item === "number" ? fechaCorta(dia) : textoDePista(item.pista)}</span>
                    {hecho && <span className="cr-rec-hecho" aria-label={t("cr_hecho")} />}
                  </Link>
                </li>;
              })}
            </ul>
          </section>}
        </aside>
      </div>
    </div>
    {!terminado && teclado && <div inert={bienvenida}><Teclado idioma={a.idioma} escribir={editar} borrar={retroceso} comprobar={() => void comprobar()} ocultar={() => setTeclado(false)} ocupado={!listo || ocupado} t={t} /></div>}
    {bienvenida && <HojaBienvenida t={t} cerrar={cerrarBienvenida} empezar={empezar} />}
  </main>;
}
