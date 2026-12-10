"use client";

import { useEffect, useMemo, useState } from "react";
import * as api from "@/lib/criptico/api";
import type { Idioma, Textos } from "@/lib/criptico/tipos";
import { AvisoIdioma } from "@/components/AvisoIdioma";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { Marca } from "../../(liga)/_ui/Marca";
import { ruta, traductor } from "./textos";
import { Esqueleto } from "./Esqueleto";

export default function Token({ idioma, textos, token, accion }: {
  idioma: Idioma; textos: Textos; token: string; accion: "confirmar" | "baja";
}) {
  const t = useMemo(() => traductor(idioma, textos), [idioma, textos]);
  const [intento, setIntento] = useState(0);
  // Cada respuesta lleva la clave de la petición que la pidió: lo que no sea de la petición actual es «cargando».
  const clavePeticion = `${token}|${accion}|${intento}`;
  const [respuesta, setRespuesta] = useState<{ clave: string; estado: string } | null>(null);
  const estado = !token ? "cr_token_invalido"
    : respuesta?.clave === clavePeticion ? respuesta.estado : "cr_cargando";
  useEffect(() => {
    if (!token) return;
    let activo = true;
    void api[accion](token).then(({ ok }) => {
      if (activo) setRespuesta({ clave: clavePeticion, estado: ok ? accion === "confirmar" ? "cr_confirmado" : "cr_baja_ok" : "cr_token_invalido" });
    }).catch(() => { if (activo) setRespuesta({ clave: clavePeticion, estado: "cr_error" }); });
    return () => { activo = false; };
  }, [token, accion, intento, clavePeticion]);
  // El cambio de idioma conserva el token: la página lo lee de la URL, igual que el enlace del correo.
  const consulta = token ? `?token=${encodeURIComponent(token)}` : "";
  return <>
    <header className="cr-cab">
      <a className="sello" href={ruta(idioma)}><Marca className="marca" /><i aria-hidden="true" /><b>{t("cr_nombre")}</b></a>
    </header>
    <main className="cr-estado" lang={idioma}>
      <h1>{t(`cr_${accion}_titulo`)}</h1>{estado === "cr_cargando" ? <Esqueleto variante="lista" etiqueta={t(estado)} /> : <p role="status">{t(estado)}</p>}
      {estado === "cr_error" && <button type="button" className="btn pri" onClick={() => setIntento(n => n + 1)}>{t("cr_reintentar")}</button>}
      <a className="cr-enlace" href={ruta(idioma)}>{t("cr_volver")}</a>
    </main>
    <footer className="cr-aviso">
      <SelectorIdioma actual={idioma} etiqueta={t("cr_idioma_selector")}
        enlaces={{ es: `${ruta("es")}/${accion}${consulta}`, en: `${ruta("en")}/${accion}${consulta}` }} />
      <AvisoIdioma idioma={idioma} enlaces={{ es: `${ruta("es")}/${accion}${consulta}`, en: `${ruta("en")}/${accion}${consulta}` }} />
    </footer>
  </>;
}
