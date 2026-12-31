import type { ClaveCalculadora } from "../catalogo";
import type { TraductorCalc } from "./formato";

export interface PreguntaFaq {
  titulo: string;
  texto: string;
}

// Única fuente de qué preguntas lleva cada calculadora: la comparten las páginas y la versión Markdown.
export const PREGUNTAS_POR_CALCULADORA: Record<ClaveCalculadora, readonly (readonly [string, string])[]> = {
  interes: [
    ["calc_interes_faq1_q", "calc_interes_faq1_d"],
    ["calc_interes_faq2_q", "calc_interes_faq2_d"],
    ["calc_interes_faq3_q", "calc_interes_faq3_d"],
  ],
  objetivo: [
    ["calc_objetivo_faq1_q", "calc_objetivo_faq1_d"],
    ["calc_objetivo_faq2_q", "calc_objetivo_faq2_d"],
    ["calc_objetivo_faq3_q", "calc_objetivo_faq3_d"],
    ["calc_objetivo_faq4_q", "calc_objetivo_faq4_d"],
  ],
  fire: [
    ["calc_fire_faq1_q", "calc_fire_faq1_d"],
    ["calc_fire_faq2_q", "calc_fire_faq2_d"],
    ["calc_fire_faq3_q", "calc_fire_faq3_d"],
    ["calc_fire_faq4_q", "calc_fire_faq4_d"],
  ],
  comisiones: [
    ["calc_comisiones_faq1_q", "calc_comisiones_faq1_d"],
    ["calc_comisiones_faq2_q", "calc_comisiones_faq2_d"],
    ["calc_comisiones_faq3_q", "calc_comisiones_faq3_d"],
    ["calc_comisiones_faq4_q", "calc_comisiones_faq4_d"],
  ],
  rentabilidad: [
    ["calc_rentabilidad_faq1_q", "calc_rentabilidad_faq1_d"],
    ["calc_rentabilidad_faq2_q", "calc_rentabilidad_faq2_d"],
    ["calc_rentabilidad_faq3_q", "calc_rentabilidad_faq3_d"],
    ["calc_rentabilidad_faq4_q", "calc_rentabilidad_faq4_d"],
  ],
  activos: [
    ["activos_faq1_q", "activos_faq1_d"],
    ["activos_faq2_q", "activos_faq2_d"],
    ["activos_faq3_q", "activos_faq3_d"],
    ["activos_faq4_q", "activos_faq4_d"],
  ],
};

export function preguntasDeCalculadora(clave: ClaveCalculadora, t: TraductorCalc): PreguntaFaq[] {
  return PREGUNTAS_POR_CALCULADORA[clave].map(([q, d]) => ({ titulo: t(q), texto: t(d) }));
}

export function PreguntasFrecuentes({ titulo, faq }: { titulo: string; faq: readonly PreguntaFaq[] }) {
  return (
    <section className="calc-faq" aria-label={titulo}>
      <h2>{titulo}</h2>
      {faq.map((p) => (
        <div key={p.titulo} className="calc-faq-item">
          <h3>{p.titulo}</h3>
          <p>{p.texto}</p>
        </div>
      ))}
    </section>
  );
}
