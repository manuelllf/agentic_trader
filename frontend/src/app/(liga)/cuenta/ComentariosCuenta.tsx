"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { llamar } from "@/lib/liga/api";
import { Hoja } from "../_ui/Hoja";
import { Chevron, Icono, useNavCuenta } from "./marco";
import "./ComentariosCuenta.css";

/** Fila «Enviar comentarios» al final del grupo de ayuda de Cuenta. */
export function FilaComentarios({ onAbrir }: { onAbrir: () => void }) {
  const t = useTranslations();
  return (
    <li>
      <button type="button" className="cu-celda con-ico" onClick={onAbrir}>
        <Icono glifo="bug" />
        <span className="cu-txt"><b>{t("account_enviar_comentarios")}</b></span>
        <Chevron />
      </button>
    </li>
  );
}

type ResultadoComentario = { id?: number };

/** Hoja con un texto libre, Cancelar/Enviar, error en línea y pie de privacidad. */
export function HojaComentarios({ abierta, onCerrar }: { abierta: boolean; onCerrar: () => void }) {
  const t = useTranslations();
  const { avisar } = useNavCuenta();
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mal, setMal] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!abierta) return;
    const id = window.setTimeout(() => campo.current?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [abierta]);

  const cerrar = () => {
    if (enviando) return;
    setTexto("");
    setError(null);
    setMal(false);
    onCerrar();
  };

  const enviar = async () => {
    if (enviando) return;
    const limpio = texto.trim();
    if (!limpio) {
      setMal(true);
      setError(t("account_comentario_vacio"));
      campo.current?.focus();
      return;
    }
    setEnviando(true);
    setError(null);
    setMal(false);
    try {
      const resultado = await llamar<ResultadoComentario>("/liga/yo/comentarios", {
        method: "POST",
        body: JSON.stringify({ texto: limpio }),
      });
      if (typeof resultado === "string") {
        setError(resultado);
        return;
      }
      setTexto("");
      onCerrar();
      avisar(t("account_comentario_enviado"));
    } catch {
      setError(t("account_comentario_error"));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja
      abierta={abierta}
      titulo={t("account_enviar_comentarios")}
      cancelar={t("common_cancelar")}
      accion={t("common_enviar")}
      accionDesactivada={enviando}
      onAccion={() => void enviar()}
      onCerrar={cerrar}
    >
      <div className="cu cm-cu">
        <div className={`cu-campo-app cm-campo${mal ? " mal" : ""}`}>
          <textarea
            ref={campo}
            id="comentario-texto"
            className="cm-tx"
            rows={4}
            placeholder={t("account_comentario_ph")}
            aria-label={t("account_comentario_aria")}
            value={texto}
            disabled={enviando}
            onChange={(e) => {
              setTexto(e.target.value);
              setError(null);
              setMal(false);
            }}
          />
        </div>
        {error && (
          <p className="cu-error cm-error" role="alert">
            {error}
          </p>
        )}
        <p className="cu-pie cm-pie">{t("account_comentario_pie")}</p>
      </div>
    </Hoja>
  );
}
