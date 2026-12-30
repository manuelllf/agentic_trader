"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cambiarResumenCorreo, estadoAvisos, guardarAvisosCorreo, probarAvisoCuenta } from "@/lib/liga/avisos";
import { useSesion } from "../_sesion/SesionContext";
import { Interruptor } from "./Interruptor";
import { BarraCuenta, CampoCuenta, CuerpoCuenta, useNavCuenta } from "./marco";
import { usePushDispositivo } from "./usePushDispositivo";

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Avisos en espera: grupos y rótulos reales; descripciones, correo e interruptores, de hueso. */
function EsqueletoAvisos() {
  const t = useTranslations();
  const fila = (titulo: string, lineas: string[]) => (
    <li className="cu-fila-int">
      <div className="cu-fila-int-texto">
        <b>{titulo}</b>
        {lineas.map((ancho) => (
          <span key={ancho} className="cu-esq" style={{ width: ancho, height: 13, marginTop: 6 }} />
        ))}
      </div>
      <span className="cu-esq" style={{ width: 56, height: 32, borderRadius: 999, marginTop: 6 }} />
    </li>
  );
  return (
    <>
      <BarraCuenta titulo={t("account_avisos")} />
      <CuerpoCuenta>
        <div className="cu-secciones" role="status" aria-live="polite">
          <span className="sr-only">{t("common_cargando")}</span>
          <div className="cu-avisos-bloque">
            <p className="cu-sec-t">{t("account_avisos_grupo_dispositivo")}</p>
            <ul className="cu-grupo cu-grupo-avisos">
              {fila(t("account_avisos_push"), ["86%", "62%", "78%", "48%"])}
            </ul>
          </div>
          <div className="cu-avisos-bloque">
            <p className="cu-sec-t">{t("account_avisos_grupo_correo")}</p>
            <ul className="cu-grupo cu-grupo-avisos">
              {fila(t("account_avisos_por_correo"), [])}
              {fila(t("account_avisos_resumen"), ["72%", "38%"])}
            </ul>
          </div>
          <div className="cu-correo-bloque" aria-hidden="true">
            <p className="cu-etiqueta">{t("account_avisos_enviar_a")}</p>
            <span className="cu-esq" style={{ width: "100%", height: 50, borderRadius: 14 }} />
            <span className="cu-esq" style={{ width: "68%", height: 12, marginTop: 10 }} />
          </div>
          <button type="button" className="cu-btn-app neutro" disabled>
            {t("account_avisos_probar")}
          </button>
        </div>
      </CuerpoCuenta>
    </>
  );
}

/** Avisos de la cuenta (como PantallaAvisosCuenta): tres filas con interruptor, campo de correo y botón de prueba. */
export function AvisosCuenta() {
  const t = useTranslations();
  const { yo, email, yoFallo, refrescarYo } = useSesion();
  const { avisar } = useNavCuenta();
  const push = usePushDispositivo();
  const cuenta = email ?? "";
  const [correoActivo, setCorreoActivo] = useState(Boolean(yo?.avisos_correo));
  const [tocado, setTocado] = useState(false);
  const [direccion, setDireccion] = useState(yo?.correo_avisos ?? "");
  const [guardada, setGuardada] = useState(yo?.correo_avisos ?? "");
  const [error, setError] = useState<string | null>(null);
  // Esta pantalla puede abrir antes de que llegue el perfil: se sincroniza al llegar, salvo que ya se haya tocado.
  const [yoSincronizado, setYoSincronizado] = useState<typeof yo>(null);
  if (yo && !tocado && yoSincronizado !== yo) {
    setYoSincronizado(yo);
    setCorreoActivo(Boolean(yo.avisos_correo));
    setDireccion(yo.correo_avisos ?? "");
    setGuardada(yo.correo_avisos ?? "");
  }

  const [resumenActivo, setResumenActivo] = useState(false);
  const [resumenOcupado, setResumenOcupado] = useState(true);
  const [resumenError, setResumenError] = useState(false);

  // Marca breve junto al interruptor que acaba de guardar, como en la maqueta.
  const [hecho, setHecho] = useState<string | null>(null);
  useEffect(() => {
    if (!hecho) return;
    const id = setTimeout(() => setHecho(null), 1400);
    return () => clearTimeout(id);
  }, [hecho]);
  const marcarHecho = (clave: string) => setHecho(clave);

  const [probandoAviso, setProbandoAviso] = useState(false);
  const [pruebaError, setPruebaError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const estado = await estadoAvisos();
        if (!vivo) return;
        if (typeof estado === "string") setResumenError(true);
        else setResumenActivo(estado.resumen_correo ?? true);
      } catch {
        if (vivo) setResumenError(true);
      } finally {
        if (vivo) setResumenOcupado(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  async function cambiarResumen(activo: boolean) {
    if (resumenOcupado) return;
    const anterior = resumenActivo;
    setResumenActivo(activo);
    setResumenOcupado(true);
    setResumenError(false);
    try {
      const r = await cambiarResumenCorreo(activo);
      if (typeof r === "string") throw new Error(r);
      marcarHecho("resumen");
    } catch {
      setResumenActivo(anterior);
      setResumenError(true);
    } finally {
      setResumenOcupado(false);
    }
  }

  async function probarAviso() {
    if (probandoAviso) return;
    setProbandoAviso(true);
    setPruebaError(null);
    try {
      const r = await probarAvisoCuenta();
      if (typeof r === "string") setPruebaError(t("avisos_probar_error"));
      else avisar(t("app_avisos_probar_ok", { ok: r.ok, total: r.dispositivos }));
    } catch {
      setPruebaError(t("avisos_probar_error"));
    } finally {
      setProbandoAviso(false);
    }
  }

  async function guardar(activo: boolean, valor: string): Promise<boolean> {
    const limpio = valor.trim();
    if (limpio && !CORREO.test(limpio)) {
      setError(t("account_avisos_correo_invalido"));
      return false;
    }
    setError(null);
    const propia = !limpio || limpio.toLowerCase() === cuenta.toLowerCase() ? null : limpio;
    const r = await guardarAvisosCorreo(activo, propia);
    if (typeof r === "string") {
      setError(r);
      return false;
    }
    setGuardada(limpiaNormalizada(limpio, cuenta));
    refrescarYo();
    marcarHecho("correo");
    return true;
  }

  async function cambiarCorreo(activo: boolean) {
    setTocado(true);
    setCorreoActivo(activo);
    if (!(await guardar(activo, direccion))) setCorreoActivo(!activo);
  }

  async function salirDelCampo() {
    const limpio = direccion.trim();
    if (limpio === guardada) return;
    if (await guardar(correoActivo, limpio)) {
      if (!limpio || limpio.toLowerCase() === cuenta.toLowerCase()) setDireccion("");
      avisar(t("account_avisos_guardado"));
    }
  }

  const pushFijo =
    push.ocupado || push.estado === "cargando" || push.estado === "no-disponible" || push.estado === "bloqueado";
  const descPush =
    push.estado === "bloqueado"
      ? t("account_avisos_bloqueados")
      : push.estado === "no-disponible"
        ? t("account_avisos_no_disponibles")
        : t("app_cuenta_avisos_push_desc");

  const filas = [
    {
      clave: "push",
      titulo: t("account_avisos_push"),
      desc: descPush,
      valor: push.estado === "activo",
      desactivado: pushFijo,
      alCambiar: (activo: boolean) => void (activo ? push.activar() : push.desactivar()),
    },
    {
      clave: "correo",
      titulo: t("account_avisos_por_correo"),
      desc: "",
      valor: correoActivo,
      desactivado: false,
      alCambiar: (activo: boolean) => void cambiarCorreo(activo),
    },
    {
      clave: "resumen",
      titulo: t("account_avisos_resumen"),
      desc: t("app_cuenta_avisos_resumen_desc"),
      valor: resumenActivo,
      desactivado: resumenOcupado,
      alCambiar: (activo: boolean) => void cambiarResumen(activo),
    },
  ];

  const alerta = error ?? push.error ?? (resumenError ? t("avisos_resumen_error") : null) ?? pruebaError;

  if (!yo && !yoFallo) return <EsqueletoAvisos />;

  const fila = (f: (typeof filas)[number]) => (
    <li key={f.clave} className="cu-fila-int">
      <div className="cu-fila-int-texto">
        <b>{f.titulo}</b>
        {f.desc && <span>{f.desc}</span>}
      </div>
      <span className={`sg-minicheck${hecho === f.clave ? " on" : ""}`} aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
      <Interruptor activo={f.valor} etiqueta={f.titulo} desactivado={f.desactivado} onCambio={f.alCambiar} />
    </li>
  );

  return (
    <>
      <BarraCuenta titulo={t("account_avisos")} />
      <CuerpoCuenta>
        <div className="cu-secciones">
          <div className="cu-avisos-bloque">
            <p className="cu-sec-t">{t("account_avisos_grupo_dispositivo")}</p>
            <ul className="cu-grupo cu-grupo-avisos">{fila(filas[0])}</ul>
          </div>
          <div className="cu-avisos-bloque">
            <p className="cu-sec-t">{t("account_avisos_grupo_correo")}</p>
            <ul className="cu-grupo cu-grupo-avisos">{filas.slice(1).map(fila)}</ul>
          </div>

          <div className="cu-correo-bloque">
            <label className="cu-etiqueta" htmlFor="avisos-direccion">
              {t("account_avisos_enviar_a")}
            </label>
            <CampoCuenta
              id="avisos-direccion"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              maxLength={254}
              value={direccion}
              placeholder={cuenta || t("app_cuenta_avisos_correo_ph")}
              aria-label={t("account_avisos_enviar_a")}
              onChange={(e) => {
                setTocado(true);
                setDireccion(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onBlur={() => void salirDelCampo()}
            />
            <p className="cu-mini">{t("account_avisos_enviar_a_ayuda")}</p>
          </div>

          {alerta && (
            <p className="cu-error" role="alert">
              {alerta}
            </p>
          )}

          <button
            type="button"
            className="cu-btn-app neutro"
            disabled={probandoAviso || push.ocupado}
            onClick={() => void probarAviso()}
          >
            {probandoAviso ? t("account_avisos_probando") : t("account_avisos_probar")}
          </button>
        </div>
      </CuerpoCuenta>
    </>
  );
}

function limpiaNormalizada(limpio: string, cuenta: string): string {
  return !limpio || limpio.toLowerCase() === cuenta.toLowerCase() ? "" : limpio;
}
