"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  activarAvisos, avisosAltaPara, guardarAvisosCorreo, marcarAvisosPreguntados, posponerAvisos,
  type PantallaAvisos,
} from "@/lib/liga/avisos";
import { destinoSeguro } from "@/lib/liga/supabase";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { AvisosAltaVista } from "./AvisosAltaVista";

export default function AvisosAlta() {
  const t = useTranslations();
  const { estado, yo } = useSesionRequerida("/avisos-alta");
  const [destino, setDestino] = useState<string | null>(null);
  const [variante, setVariante] = useState<PantallaAvisos | null>(null);
  const [desdeEstrategia, setDesdeEstrategia] = useState(false);
  // Cuentas nuevas: el correo parte activado. Si ya lo tenían encendido, sigue como estaba.
  const [correo, setCorreo] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (estado !== "dentro" || !yo) return;
    let vivo = true;
    const params = new URLSearchParams(window.location.search);
    const next = destinoSeguro(params.get("next"));
    const origen = params.get("desde") === "estrategia" ? "estrategia" : "resto";
    void avisosAltaPara(origen, next).then(resultado => {
      if (!vivo) return;
      // Solo correo y ya activado: no hay nada que preguntar.
      if (!resultado || (resultado === "correo" && yo.avisos_correo)) { window.location.assign(next); return; }
      setDestino(next);
      setDesdeEstrategia(origen === "estrategia");
      setCorreo(yo.avisos_correo ?? true);
      setVariante(resultado);
    });
    return () => { vivo = false; };
  }, [estado, yo]);

  // El correo se guarda con cualquier salida de la pantalla; sin tocar la dirección que ya eligiera.
  async function guardarCorreo() {
    if (correo === (yo?.avisos_correo ?? false)) return;
    await guardarAvisosCorreo(correo, yo?.correo_avisos ?? null);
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
