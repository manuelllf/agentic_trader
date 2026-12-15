// Gráfico de ejemplo estrategia contra S&P 500 (la "horquilla"): dos líneas y la zona entre ambas.

import { area, puntos, trazo, type Lienzo } from "./curvas";

type Props = {
  estrategia: readonly number[];
  sp: readonly number[];
  lienzo: Lienzo;
  /** Zona rayada cuando la estrategia va por detrás del S&P; rellena cuando va por delante. */
  delante?: boolean;
  /** Distingue el patrón de rayas de cada gráfico en la misma página. */
  id?: string;
  className?: string;
  etiqueta?: string;
};

export function Horquilla({ estrategia, sp, lienzo, delante = true, id, className, etiqueta }: Props) {
  const e = puntos(estrategia, lienzo);
  const s = puntos(sp, lienzo);
  const patron = id ? `rayado-${id}` : undefined;
  return (
    <svg className={className ? `horquilla ${className}` : "horquilla"}
      viewBox={`0 0 ${lienzo.ancho} ${lienzo.alto}`} preserveAspectRatio="none"
      {...(etiqueta ? { role: "img", "aria-label": etiqueta } : {})}>
      {!delante && patron && (
        <pattern id={patron} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" fill="none" />
          <line x1="0" y1="0" x2="0" y2="5" className="rayas" />
        </pattern>
      )}
      <path className={delante ? "area-adelante" : "area-detras"}
        style={delante || !patron ? undefined : { fill: `url(#${patron})` }} d={area(e, s)} />
      <path className="sp" d={trazo(s)} />
      <path className="est" d={trazo(e)} />
    </svg>
  );
}
