import { Horquilla } from "../_portada/Horquilla";
import { porcentaje, porcentajeSinSigno, puntosPorcentuales, type Idioma } from "../_portada/formato";
import { EJEMPLOS } from "./ejemplos";

type Traducir = (clave: string) => string;

const ALTO = 130;
const MARGEN = 12;

/** "Cómo le iría": cifras y gráfico de ejemplo, avisados como inventados. */
export function EjemploResultado({ clave, t, idioma }: { clave: string; t: Traducir; idioma: Idioma }) {
  const ej = EJEMPLOS[clave];
  if (!ej) return null;
  const todos = [...ej.estrategia, ...ej.sp];
  const lienzo = { ancho: 320, alto: ALTO, margen: MARGEN, maximo: Math.max(...todos), minimo: Math.min(0, ...todos) };
  return (
    <div className="cuadro-resultado">
      <div className="cuadro-resultado-cab">
        <h2>{t("estr_ej_titulo")}</h2>
        <span className="etiqueta-ej">{t("estr_ej_etiqueta")}</span>
      </div>
      <div className="cuadro-resultado-cifras">
        <div><small>{t("portada_mock_rentabilidad")}</small>
          <b className={`cifra ${ej.rentabilidad >= 0 ? "pos" : ""}`}>{porcentaje(ej.rentabilidad, idioma)}</b></div>
        <div><small>{t("portada_mock_riesgo")}</small><b className="cifra">{porcentajeSinSigno(ej.riesgo, idioma)}</b></div>
        <div><small>{t("portada_mock_alfa")}</small>
          <b className={`cifra ${ej.alfa >= 0 ? "pos" : ""}`}>{puntosPorcentuales(ej.alfa, idioma)}</b></div>
      </div>
      <Horquilla estrategia={ej.estrategia} sp={ej.sp} lienzo={lienzo} delante={ej.delante} id={`ej-${clave}`}
        etiqueta={t("portada_mock_grafico_aria")} />
      <div className="mock-leyenda">
        <span><i className="est" />{t("portada_mock_estrategia")}</span>
        <span><i className="sp" />S&amp;P 500</span>
        <span><i className="alfa-i" />{t("portada_mock_alfa")}</span>
      </div>
    </div>
  );
}
