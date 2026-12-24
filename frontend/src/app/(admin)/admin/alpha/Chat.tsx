"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Esqueleto } from "../_panel/ui";
import { AgenteError, getAgente, postAgente, TIMEOUT_CHAT_MS } from "./api";
import { fecha } from "./formato";
import type { ConversacionChat, ListaConversaciones, MensajeChat, ResumenConversacion } from "./tipos";

const ICO_EQUIS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m6.500 6.500 11 11M17.500 6.500l-11 11" />
  </svg>
);
const ICO_LISTA = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 7h10.500M9 12h10.500M9 17h10.500" /><path d="M4.800 7h.01M4.800 12h.01M4.800 17h.01" strokeWidth="2.600" />
  </svg>
);
const ICO_SUBIR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 19V5.500M6.500 11 12 5.500l5.500 5.500" />
  </svg>
);

/** Un mensaje tal cual: párrafos de texto, nunca HTML. */
function MensajeBurbuja({ m }: { m: MensajeChat }) {
  const parrafos = m.contenido.split(/\n{2,}/).filter(Boolean);
  return (
    <div className={m.papel === "agente" ? "pa-chat-el" : "pa-chat-yo"}>
      {parrafos.map((p, i) => <p key={i}>{p}</p>)}
    </div>
  );
}

/** Preguntar a Alpha: lo inicia el dueño y solo pregunta y responde; desde aquí no ejecuta órdenes. */
export default function Chat({ alCerrar }: { alCerrar: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const [lista, setLista] = useState<ResumenConversacion[] | null>(null);
  const [errorLista, setErrorLista] = useState<AgenteError | null>(null);
  const [vista, setVista] = useState<"hilo" | "lista">("hilo");
  const [actualId, setActualId] = useState<number | null>(null);
  const [tituloActual, setTituloActual] = useState("");
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [cargandoHilo, setCargandoHilo] = useState(true);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const cajaRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const tempRef = useRef(0);
  const montadoRef = useRef(true);
  const enviandoRef = useRef(false);

  const abrir = useCallback(async (id: number) => {
    setCargandoHilo(true);
    setErrorEnvio(null);
    try {
      const conv = await getAgente<ConversacionChat>(`/v1/chat/${id}`);
      if (!montadoRef.current) return;
      setActualId(conv.id);
      setTituloActual(conv.titulo ?? "");
      setMensajes(conv.mensajes ?? []);
    } catch (e) {
      if (!montadoRef.current) return;
      setActualId(null);
      setTituloActual("");
      setMensajes([]);
      setErrorEnvio(e instanceof AgenteError && e.estado === 404 ? "pnl_agente_chat_error_404" : "pnl_agente_chat_error");
    } finally {
      if (montadoRef.current) setCargandoHilo(false);
    }
  }, []);

  const cargarLista = useCallback(() => getAgente<ListaConversaciones>("/v1/chat").then(async datos => {
    if (!montadoRef.current) return;
    const items = [...(datos.items ?? [])].sort((a, b) => Date.parse(b.actualizado_en) - Date.parse(a.actualizado_en));
    setLista(items);
    if (items[0]) await abrir(items[0].id);
    else setCargandoHilo(false);
  }).catch(e => {
    if (!montadoRef.current) return;
    setErrorLista(e instanceof AgenteError ? e : new AgenteError("red"));
    setCargandoHilo(false);
  }), [abrir]);

  useEffect(() => {
    montadoRef.current = true;
    void cargarLista();
    return () => { montadoRef.current = false; };
  }, [cargarLista]);

  useEffect(() => {
    const previo = document.body.style.overflow;
    const escritorio = typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1024px)").matches;
    if (!escritorio) document.body.style.overflow = "hidden";
    if (escritorio) campoRef.current?.focus();
    const alTecla = (e: KeyboardEvent) => { if (e.key === "Escape") alCerrar(); };
    window.addEventListener("keydown", alTecla);
    return () => {
      document.body.style.overflow = previo;
      window.removeEventListener("keydown", alTecla);
    };
  }, [alCerrar]);

  useEffect(() => {
    const caja = cajaRef.current;
    if (caja) caja.scrollTop = caja.scrollHeight;
  }, [mensajes, enviando, vista, cargandoHilo]);

  const ajustar = () => {
    const el = campoRef.current;
    if (!el) return;
    el.style.height = "24px";
    el.style.height = `${Math.min(120, el.scrollHeight)}px`;
  };

  const enviar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const contenido = texto.trim();
    if (!contenido || enviandoRef.current) return;
    enviandoRef.current = true;
    setEnviando(true);
    setErrorEnvio(null);
    tempRef.current -= 1;
    const temp = tempRef.current;
    setMensajes(m => [...m, { id: temp, papel: "dueno", contenido, creado: new Date().toISOString() }]);
    setTexto("");
    if (campoRef.current) campoRef.current.style.height = "24px";
    let creadaTitulo: string | null = null;
    try {
      let id = actualId;
      if (id === null) {
        const creada = await postAgente<ConversacionChat>("/v1/chat", {});
        id = creada.id;
        creadaTitulo = creada.titulo ?? "";
        setActualId(id);
        setTituloActual(creadaTitulo);
      }
      const respuesta = await postAgente<MensajeChat>(`/v1/chat/${id}/mensajes`, { texto: contenido }, { timeoutMs: TIMEOUT_CHAT_MS });
      setMensajes(m => [...m, respuesta]);
      const tituloLista = (id === actualId ? tituloActual : creadaTitulo) ?? "";
      setLista(l => {
        const previas = l ?? [];
        const vieja = previas.find(x => x.id === id);
        return [{
          id, titulo: tituloLista || vieja?.titulo || "",
          creado: vieja?.creado ?? respuesta.creado,
          actualizado_en: respuesta.creado, n_mensajes: (vieja?.n_mensajes ?? 0) + 2,
        }, ...previas.filter(x => x.id !== id)];
      });
    } catch (e) {
      // Sin reintento automático: el texto vuelve al campo y lo manda el dueño si quiere.
      setMensajes(m => m.filter(x => x.id !== temp));
      setTexto(contenido);
      const estado = e instanceof AgenteError ? e.estado : undefined;
      if (estado === 404) {
        setActualId(null);
        setTituloActual("");
        setErrorEnvio("pnl_agente_chat_error_404");
      } else if (estado === 429 || estado === 503 || estado === 422) {
        setErrorEnvio(`pnl_agente_chat_error_${estado}`);
      } else {
        setErrorEnvio("pnl_agente_chat_error");
      }
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
      campoRef.current?.focus();
    }
  };

  const nueva = () => {
    setVista("hilo");
    setActualId(null);
    setTituloActual("");
    setMensajes([]);
    setErrorEnvio(null);
    setCargandoHilo(false);
  };

  const abrirDeLista = (id: number) => {
    setVista("hilo");
    void abrir(id);
  };

  return (
    <>
      <button type="button" className="pa-velo" aria-label={t("pnl_agente_chat_cerrar")} onClick={alCerrar} />
      <section className="pa-chat" role="dialog" aria-modal="true" aria-label={t("pnl_agente_chat_titulo")}>
        <header className="pa-chat-cab">
          <span>Alpha</span>
          <span className="pa-chat-cab-acc">
            <button type="button" className="pa-ico-btn" aria-label={t("pnl_agente_chat_lista")} aria-pressed={vista === "lista"}
              onClick={() => setVista(v => (v === "lista" ? "hilo" : "lista"))}>{ICO_LISTA}</button>
            <button type="button" className="pa-ico-btn" aria-label={t("pnl_agente_chat_cerrar")} onClick={alCerrar}>{ICO_EQUIS}</button>
          </span>
        </header>
        {vista === "lista" ? (
          <div className="pa-hablado" ref={cajaRef}>
            <button type="button" className="pa-btn neu pa-chat-nueva" onClick={nueva}>{t("pnl_agente_chat_nueva")}</button>
            {errorLista ? (
              <div role="alert">
                <p className="pa-pie-line">{t("pnl_agente_chat_error")}</p>
                <button type="button" className="pa-link" onClick={() => { setLista(null); setErrorLista(null); void cargarLista(); }}>{t("pnl_agente_reintentar")}</button>
              </div>
            ) : lista === null ? <Esqueleto filas={3} etiqueta={t("pnl_agente_cargando")} />
            : lista.length === 0 ? <p className="pa-pie-line">{t("pnl_agente_chat_sin_conversaciones")}</p>
            : (
              <ul className="pa-filas">
                {lista.map(c => (
                  <li key={c.id}>
                    <button type="button" className="pa-fila linea-arriba" aria-current={c.id === actualId ? true : undefined} onClick={() => abrirDeLista(c.id)}>
                      <span className="c">
                        <b>{c.titulo || t("pnl_agente_chat_sin_titulo")}</b>
                        <small>{fecha(c.actualizado_en, locale)} · {t("pnl_agente_chat_mensajes", { n: c.n_mensajes })}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <>
            <div className="pa-hablado" ref={cajaRef}>
              {cargandoHilo ? <Esqueleto filas={3} etiqueta={t("pnl_agente_cargando")} />
                : mensajes.length === 0 ? (
                  <div className="pa-chat-vacio"><p>{t("pnl_agente_chat_vacio_texto")}</p></div>
                ) : mensajes.map(m => <MensajeBurbuja key={m.id} m={m} />)}
              {enviando && (
                <div className="pa-chat-espera" role="status">
                  <span>{t("pnl_agente_chat_pensando")}</span><i /><i />
                </div>
              )}
            </div>
            {errorEnvio && <p className="pa-chat-error" role="alert">{t(errorEnvio)}</p>}
            <form className="pa-compositor" onSubmit={enviar}>
              <textarea ref={campoRef} rows={1} value={texto}
                placeholder={t("pnl_agente_chat_placeholder")} aria-label={t("pnl_agente_chat_placeholder")}
                onChange={e => setTexto(e.target.value)} onInput={ajustar}
                onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void enviar(); } }} />
              <button type="submit" aria-label={t("pnl_agente_chat_enviar")} disabled={!texto.trim() || enviando}>{ICO_SUBIR}</button>
            </form>
          </>
        )}
      </section>
    </>
  );
}
