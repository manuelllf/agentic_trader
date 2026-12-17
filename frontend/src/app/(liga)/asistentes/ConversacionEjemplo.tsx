"use client";

import { useState } from "react";

export type ConversacionEjemploDatos = {
  id: string;
  etiqueta: string;
  pregunta: string;
  respuesta: string[];
};

export function ConversacionEjemplo({
  etiqueta,
  ariaTema,
  conversaciones,
}: {
  etiqueta: string;
  ariaTema: string;
  conversaciones: ConversacionEjemploDatos[];
}) {
  const [activa, setActiva] = useState(conversaciones[0]?.id ?? "");
  return (
    <aside className="asist-chat" aria-label={etiqueta}>
      <div className="asist-chat-cab">
        <span className="asist-chat-etiqueta">{etiqueta}</span>
        <div className="asist-chat-tabs" role="group" aria-label={ariaTema}>
          {conversaciones.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === activa}
              onClick={() => setActiva(c.id)}
            >
              {c.etiqueta}
            </button>
          ))}
        </div>
      </div>
      {conversaciones.map((c) => (
        <div key={c.id} id={`asist-hilo-${c.id}`} className="asist-chat-hilo" hidden={c.id !== activa}>
          <div className="asist-msg-u">{c.pregunta}</div>
          <div className="asist-msg-a">
            {c.respuesta.map((parrafo, i) => (
              <p key={i}>{parrafo}</p>
            ))}
          </div>
        </div>
      ))}
    </aside>
  );
}
