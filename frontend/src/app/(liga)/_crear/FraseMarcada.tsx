"use client";

import { marcarFragmentos } from "./propuesta";

type Props = {
  frase: string;
  fragmentos?: readonly (string | null | undefined)[];
};

/** Frase del usuario con los fragmentos aplicados resaltados sobre fondo de acento. */
export function FraseMarcada({ frase, fragmentos }: Props) {
  const segmentos = !fragmentos || fragmentos.length === 0
    ? [{ texto: frase, marcado: false }]
    : marcarFragmentos(frase, fragmentos);

  return (
    <p className="cr-dicho">
      {segmentos.map((seg, i) => (
        seg.marcado ? <mark key={i}>{seg.texto}</mark> : <span key={i}>{seg.texto}</span>
      ))}
    </p>
  );
}
