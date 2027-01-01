"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import {
  activarAvisos, avisosAltaPara, correoInicial, guardarAvisosCorreo, marcarAvisosPreguntados, posponerAvisos,
  type PantallaAvisos,
} from "@/lib/liga/avisos";
import { mutar } from "@/lib/liga/cache";
import type { Yo } from "@/lib/liga/api";
import { codificarDestino, destinoSeguro, useSupabase } from "@/lib/liga/supabase";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { AvisosAltaVista } from "./AvisosAltaVista";

export default function AvisosAlta() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const { estado, yo } = useSesionRequerida("/avisos-alta");
  const sb = useSupabase();
  const [destino, setDestino] = useState<string | null>(null);
  const [variante, setVariante] = useState<PantallaAvisos | null>(null);
  const [desdeEstrategia, setDesdeEstrategia] = useState(false);
  // Cuentas nuevas: el correo parte activado. Las antiguas ven lo que tenían elegido.
  const [correo, setCorreo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (estado !== "dentro" || !yo) return;
    let vivo = true;
    const params = new URLSearchParams(window.location.search);
    const next = rutaEnIdioma(destinoSeguro(codificarDestino(params.get("next"))), idioma);
    const origen = params.get("desde") === "estrategia" ? "estrategia" : "resto";
    const creada = sb ? sb.auth.getSession().then(({ data }) => data.session?.user.created_at) : Promise.resolve(undefined);
    void Promise.all([avisosAltaPara(origen, next), creada]).then(([resultado, creadaEn]) => {
      if (!vivo) return;
      // Solo correo y ya activado: no hay nada que preguntar.
      if (!resultado || (resultado === "correo" && yo.avisos_correo)) { window.location.assign(next); return; }
      setDestino(next);
      setDesdeEstrategia(origen === "estrategia");
      setCorreo(correoInicial(yo.avisos_correo, creadaEn));
      setVariante(resultado);
    });
    return () => { vivo = false; };
  }, [estado, yo, sb, idioma]);

  // El correo se guarda con cualquier salida de la pantalla; sin tocar la dirección que ya eligiera.
  async function guardarCorreo() {
    if (correo === (yo?.avisos_correo ?? false)) return;
    const guardado = await guardarAvisosCorreo(correo, yo?.correo_avisos ?? null);
    if (yo && typeof guardado !== "string") {
      mutar<Yo>("yo", (previo) => ({ ...(previo ?? yo), avisos_correo: guardado.activo, correo_avisos: guardado.correo }));
    }
  }

  async function salir(marcar: () => void) {
    if (ocupado || !destino) return;
    setOcupado(true);
    await guardarCorreo();
    marcar();
    window.location.assign(destino);
  }

  const seguir = () => salir(marcarAvisosPreguntados);
  // Tras apuntar la primera estrategia ya no se vuelve a preguntar.
  const ahoraNo = () => salir(desdeEstrategia ? marcarAvisosPreguntados : posponerAvisos);

  async function activar() {
    if (ocupado || !destino) return;
    setOcupado(true);
    setError(null);
    const resultado = await activarAvisos();
    if (resultado === "error") {
      setError(t("account_avisos_error"));
      setOcupado(false);
      return;
    }
    await guardarCorreo();
    // Un aviso cerrado sin responder vuelve a salir; el permiso negado no vuelve.
    if (resultado !== "cancelado") marcarAvisosPreguntados();
    window.location.assign(destino);
  }

  if (estado !== "dentro" || !variante || !destino) return null;
  return <AvisosAltaVista variante={variante} ocupado={ocupado} error={error} correo={correo}
    onCorreo={setCorreo} onActivar={() => void activar()} onAhoraNo={() => void ahoraNo()}
    onSeguir={() => void seguir()} />;
}
