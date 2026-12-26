"use client";

// Vuelta del enlace de confirmación del alta: llega con `?code=`, con `token_hash` o con los tokens
// en el fragmento, y `confirmarAlta` los reconoce todos.

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import Link from "@/components/Enlace";
import { useEffect, useRef, useState } from "react";
import { destinoConAvisos } from "@/lib/liga/avisos";
import { confirmarAlta } from "@/lib/liga/registro";
import { codificarDestino, destinoSeguro, useSupabase } from "@/lib/liga/supabase";
import { Boton } from "../_ui/Boton";
import { MarcoAcceso } from "../_ui/MarcoAcceso";

export default function Confirmar() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const sb = useSupabase();
  const iniciado = useRef(false);
  const [crudo, setCrudo] = useState<string | null>(null);
  const [estado, setEstado] = useState<"comprobando" | "confirmada" | "invalido">("comprobando");
  const [ocupado, setOcupado] = useState(false);
  // Sin cliente de Supabase el enlace no se puede comprobar: se marca durante el render, no en el efecto.
  if (sb === null && estado !== "invalido") setEstado("invalido");

  useEffect(() => {
    if (sb === undefined || iniciado.current) return;
    // El enlace solo vale una vez: no se procesa de nuevo si el efecto se repite.
    iniciado.current = true;
    // El next se lee antes de que confirmarAlta limpie la URL, o se perdería.
    setCrudo(new URLSearchParams(window.location.search ?? "").get("next"));
    if (!sb) return;
    void confirmarAlta(sb).then((resultado) => {
      setEstado(resultado === "confirmada" || resultado === "con-sesion" ? "confirmada" : "invalido");
    });
  }, [sb]);

  const seguro = destinoSeguro(codificarDestino(crudo));
  const destino = rutaEnIdioma(seguro, idioma);
  // Solo se conserva un next que destinoSeguro ha aceptado, como en el alta.
  const siguiente = crudo && (seguro !== "/liga" || crudo === "/liga") ? seguro : null;

  async function entrar() {
    if (ocupado) return;
    setOcupado(true);
    window.location.assign(await destinoConAvisos("confirmar", destino));
  }

  return (
    <MarcoAcceso
      modo="tramite"
      titular={t(estado === "confirmada" ? "auth_cuenta_confirmada" : "auth_confirmar_correo")}
    >
      <div className="v3-estado">
        {estado !== "invalido" && (
          <p role="status" className={estado === "comprobando" ? "v3-nota" : "v3-texto"}>
            {t(estado === "comprobando" ? "auth_comprobando_enlace" : "auth_correo_confirmado")}
          </p>
        )}
        {estado === "confirmada" && (
          <Boton
            variante="principal"
            ancho="completo"
            className="v3-principal"
            disabled={ocupado}
            onClick={() => void entrar()}
          >
            {ocupado ? t("auth_entrando") : t("auth_entrar")}
          </Boton>
        )}
        {estado === "invalido" && (
          <>
            <p className="v3-aviso" role="alert">
              {t("auth_enlace_invalido")}
            </p>
            <Link href={siguiente ? `/entrar?next=${encodeURIComponent(siguiente)}` : "/entrar"} className="v3-principal">
              {t("auth_entrar")}
            </Link>
          </>
        )}
      </div>
    </MarcoAcceso>
  );
}
