"use client";

import { useLocale, useTranslations } from "next-intl";
import { Esqueleto, Vacio } from "../_panel/ui";
import { NoDisponible } from "./Comun";
import { fecha, urlSegura } from "./formato";
import type { ListaFuentes } from "./tipos";
import { useCarga } from "./useCarga";

const MAX_EXTRACTO = 240;

/** Las fuentes que ha leído el agente, agrupadas por empresa, con su extracto. */
export default function Fuentes() {
  const t = useTranslations();
  const locale = useLocale();
  const carga = useCarga<ListaFuentes>("/v1/fuentes?limite=50");

  if (carga.estado === "cargando") return <Esqueleto filas={4} etiqueta={t("pnl_agente_cargando")} />;
  if (carga.estado === "error" || !carga.datos) return <NoDisponible error={carga.error} onReintentar={carga.recargar} />;
  const items = carga.datos.items ?? [];
  if (!items.length) return <Vacio titulo={t("pnl_agente_fuentes_sin_datos")} />;

  const grupos = new Map<string, typeof items>();
  items.forEach(f => grupos.set(f.ticker ?? "", [...(grupos.get(f.ticker ?? "") ?? []), f]));
  const tipoDe = (tipo: string) =>
    t.has(`pnl_agente_fuente_tipo_${tipo}`) ? t(`pnl_agente_fuente_tipo_${tipo}`) : tipo;

  return (
    <div>
      {[...grupos].map(([tk, fs]) => (
        <div key={tk || "general"}>
          <h2 className="pa-mes">{tk || t("pnl_agente_fuentes_sin_ticker")}</h2>
          <ul className="pa-filas">
            {fs.map(f => {
              const url = urlSegura(f.url);
              const contenido = (
                <span className="c">
                  <b>{f.titulo || f.url}</b>
                  <small>{tipoDe(f.tipo)} · {fecha(f.leida, locale)}</small>
                  {f.extracto && <small>{f.extracto.length > MAX_EXTRACTO ? `${f.extracto.slice(0, MAX_EXTRACTO)}…` : f.extracto}</small>}
                </span>
              );
              return (
                <li key={f.id}>
                  {url
                    ? <a className="pa-fila linea-arriba" href={url} target="_blank" rel="noopener noreferrer">{contenido}</a>
                    : <div className="pa-fila linea-arriba">{contenido}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
