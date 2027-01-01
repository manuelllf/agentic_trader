"use client";

import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import Link from "@/components/Enlace";
import { useEffect, useRef, useState } from "react";
import { useBusquedaUrl } from "@/lib/navegador";
import { destinoConAvisos } from "@/lib/liga/avisos";
import { aceptarTerminos, cambiarAlias, declararEdad } from "@/lib/liga/api";
import { esAliasValido } from "@/lib/liga/proveedores";
import { codificarDestino, destinoSeguro } from "@/lib/liga/supabase";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { Boton } from "../_ui";
import { MarcoAcceso } from "../_ui/MarcoAcceso";

export default function Completar() {
  const t = useTranslations();
  const { estado, yo } = useSesionRequerida("/completar");
  // El destino sale de la URL (?next=); en el servidor no hay URL y vale el de por defecto.
  const siguiente = new URLSearchParams(useBusquedaUrl()).get("next");
  const conDestino = Boolean(siguiente);
  const idioma = normalizeLocale(useLocale()) ?? "es";
  const destino = rutaEnIdioma(destinoSeguro(codificarDestino(siguiente)), idioma);
  const [alias, setAlias] = useState("");
  const [edad, setEdad] = useState("");
  // Lo que se pedía al enviar: al aceptar cambia la cuenta y el formulario no debe cambiar con ella.
  const [enviado, setEnviado] = useState<{ edad: boolean; alias: boolean } | null>(null);
  const ocupado = enviado !== null;
  const pideEdad = enviado?.edad ?? yo?.edad_declarada === false;
  const [acepta, setAcepta] = useState(false);
  const [error, setError] = useState("");
  // Aceptar ya elige a dónde ir; el efecto solo atiende a quien llega con la cuenta completa.
  const aceptada = useRef(false);

  useEffect(() => {
    if (estado === "dentro" && yo?.pendiente === false && destino && !aceptada.current) window.location.replace(destino);
  }, [estado, yo?.pendiente, destino]);

  // Solo las cuentas nuevas tienen el alias automático; a las demás solo les falta aceptar.
  const pideAlias = enviado?.alias ?? yo?.alias.startsWith("jugador_") ?? false;

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ocupado || !acepta || !destino || estado !== "dentro" || !yo?.pendiente) return;
    if (pideAlias && !esAliasValido(alias)) {
      setError(t("auth_alias_no_valido"));
      return;
    }
    setEnviado({ edad: pideEdad, alias: pideAlias });
    setError("");
    try {
      if (pideEdad) {
        const edadNumero = Number(edad);
        if (!Number.isInteger(edadNumero) || edadNumero < 14) {
          setError(t("auth_edad_minima"));
          return;
        }
        if (edadNumero > 120) {
          setError(t("auth_edad_no_valida"));
          return;
        }
        const resultado = await declararEdad(edadNumero);
        if (typeof resultado === "string") {
          setError(resultado);
          return;
        }
      }
      if (pideAlias) {
        const perfil = await cambiarAlias(alias);
        if (typeof perfil === "string") {
          setError(perfil);
          return;
        }
      }
      aceptada.current = true;
      const aceptacion = await aceptarTerminos();
      if (typeof aceptacion === "string") {
        aceptada.current = false;
        setError(aceptacion);
        return;
      }
      // Una cuenta nueva sin destino propio empieza por los primeros pasos.
      const final = pideAlias && !conDestino ? rutaEnIdioma("/aprender", idioma) : destino;
      // `replace`: volver atrás no debe traer de nuevo esta pantalla.
      window.location.replace(await destinoConAvisos("resto", final));
    } finally {
      if (!aceptada.current) setEnviado(null);
    }
  };

  if (estado !== "dentro" || !(yo?.pendiente || ocupado) || !destino) return null;
  return (
    <MarcoAcceso modo="tramite" titular={t(pideAlias ? "auth_completa_titulo" : "auth_cambio_titulo")}>
      <div className="v3-estado">
        <p className="v3-texto">
          {t(pideEdad ? "auth_edad_y_condiciones_texto" : pideAlias ? "auth_completa_texto" : "auth_cambio_texto")}
        </p>
        <form className="v3-form" onSubmit={enviar}>
          {(pideAlias || pideEdad) && (
            <div className="v3-campos">
              {pideAlias && (
                <label className="v3-caja">
                  <input
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    aria-label={t("auth_nombre_usuario")}
                    placeholder={t("auth_nombre_usuario")}
                    value={alias}
                    onChange={(e) => setAlias(e.target.value.toLowerCase())}
                  />
                </label>
              )}
              {pideEdad && (
                <label className="v3-caja">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={14}
                    max={120}
                    step={1}
                    required
                    aria-label={t("auth_edad_etiqueta")}
                    placeholder={t("auth_edad_etiqueta")}
                    value={edad}
                    onChange={(e) => setEdad(e.target.value)}
                    aria-describedby="ayuda-edad"
                  />
                </label>
              )}
            </div>
          )}
          {pideEdad && (
            <p className="v3-ayuda" id="ayuda-edad">
              {t("auth_edad_ayuda")}
            </p>
          )}
          <label className="v3-acepta">
            <input type="checkbox" required checked={acepta} onChange={(e) => setAcepta(e.target.checked)} />
            <span className="v3-marca-sel" aria-hidden="true">
              <svg
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                focusable="false"
              >
                <path d="M2.5 7.5l3 3 6-6.5" />
              </svg>
            </span>
            <span className="v3-txt">
              {t.rich("auth_aceptacion_legal", {
                terms: (chunks) => <Link href="/legal/terminos">{chunks}</Link>,
                privacy: (chunks) => <Link href="/legal/privacidad">{chunks}</Link>,
              })}
            </span>
          </label>
          {error && (
            <p className="v3-aviso" role="alert">
              {error}
            </p>
          )}
          <Boton
            type="submit"
            variante="principal"
            ancho="completo"
            className="v3-principal"
            disabled={ocupado || !acepta || (pideEdad && !edad)}
          >
            {ocupado ? t("auth_guardando") : t(pideAlias ? "auth_completa_guardar" : "auth_cambio_guardar")}
          </Boton>
        </form>
      </div>
    </MarcoAcceso>
  );
}
