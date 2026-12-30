"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { quitarIdioma, rutaEnIdioma } from "@/i18n/rutas";
import Link from "@/components/Enlace";
import { useEffect, useRef, useState } from "react";
import { getYo, misEstrategias } from "@/lib/liga/api";
import { destinoConAvisos } from "@/lib/liga/avisos";
import { decodificarProcedencia, enviarProcedencia } from "@/lib/liga/procedencia";
import { codificarDestino, destinoSeguro, supabase, useSupabase } from "@/lib/liga/supabase";
import { Bienvenida, esperarBienvenida } from "../../_ui/Bienvenida";
import "../../_ui/marco-publico.css";

// Mismo criterio que entrar: sin estrategias y sin destino explícito, la cuenta nueva va a Crear.
async function destinoTrasEntrar(destino: string): Promise<string> {
  if (quitarIdioma(destino) !== "/liga") return destino;
  try {
    const estrategias = await misEstrategias();
    return Array.isArray(estrategias) && estrategias.length === 0 ? "/crear" : destino;
  } catch {
    return destino;
  }
}

export default function Callback() {
  const t = useTranslations();
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const sb = useSupabase();
  const iniciado = useRef(false);
  const [fallo, setFallo] = useState(false);
  const [dentro, setDentro] = useState(false);
  const [alias, setAlias] = useState<string | null>();
  // Sin cliente de Supabase no hay forma de cambiar el enlace por sesión: se marca durante el render, no en el efecto.
  if (sb === null && !fallo) setFallo(true);

  useEffect(() => {
    if (sb === undefined || iniciado.current) return;
    iniciado.current = true;
    const parametros = new URLSearchParams(window.location.search);
    const code = parametros.get("code");
    // Las plantillas de correo mandan token_hash (no depende del navegador que pidió el enlace).
    const tokenHash = parametros.get("token_hash");
    const tipo = parametros.get("type");
    const recuperacion = tipo === "recovery";
    const destino = rutaEnIdioma(destinoSeguro(codificarDestino(parametros.get("next"))), idioma);
    const procedencia = recuperacion ? null : decodificarProcedencia(parametros.get("de"));
    if (!sb) return;
    const entrar = async () => {
      if (recuperacion) { window.location.replace(destino); return; }
      const saludo = esperarBienvenida();
      setDentro(true);
      getYo().then((yo) => setAlias(yo?.alias ?? null), () => setAlias(null));
      const siguiente = await destinoConAvisos("confirmar", await destinoTrasEntrar(destino));
      await saludo;
      window.location.replace(siguiente);
    };
    void (async () => {
      try {
        const tipoOtp = tipo === "magiclink" || tipo === "recovery" ? tipo : null;
        const usaOtp = Boolean(tokenHash) && tipoOtp !== null;
        if (usaOtp || code) {
          const resultado = usaOtp
            ? await supabase()!.auth.verifyOtp({ token_hash: tokenHash!, type: tipoOtp! })
            : await supabase()!.auth.exchangeCodeForSession(code!);
          if (!resultado.error) {
            if (procedencia) void enviarProcedencia(procedencia, resultado.data?.session?.access_token);
            await entrar(); return;
          }
        }
      } catch { /* el intercambio falló: se comprueba si ya hay sesión abajo */ }
      // Antes de avisar de un enlace caducado, miramos si la sesión ya está puesta: así no
      // aparece el aviso un instante cuando la vuelta llega bien.
      const sesion = await supabase()!.auth.getSession().then(r => r.data.session, () => null);
      if (sesion) {
        if (procedencia) void enviarProcedencia(procedencia, sesion.access_token);
        await entrar();
      }
      else setFallo(true);
    })();
  }, [sb, idioma]);

  if (dentro && !fallo) return <Bienvenida alias={alias} />;

  return <main className="sencilla auth-callback">
    {fallo ? <>
      <p className="aviso" role="alert">{t("auth_enlace_invalido")}</p>
      <Link href="/entrar">{t("auth_entrar")}</Link>
    </> : <p className="nota">{t("auth_comprobando_enlace")}</p>}
  </main>;
}
