"use client";

// Verificación en dos pasos con app de códigos (como PantallaDosPasos en la app):
// sin método se activa desde aquí; con método y sesión `aal1` se pide el código para
// gestionar; con `aal2` se listan los métodos, se añade un respaldo o se quita.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/Enlace";
import { useConfirmar } from "@/components/Confirmar";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { rutaEnIdioma } from "@/i18n/rutas";
import { useBusquedaUrl, useMedia } from "@/lib/navegador";
import { codificarDestino, destinoSeguro, useSupabase } from "@/lib/liga/supabase";
import {
  desdeFactor, etiquetaMetodo, fechaMetodo, type MetodoTotp,
} from "@/lib/liga/metodosVerificacion";
import { useSesion } from "../_sesion/SesionContext";
import { BarraCuenta, CampoCuenta, CuerpoCuenta, Grupo, Icono, useNavCuenta } from "./marco";

type Estado =
  | { paso: "cargando" }
  | { paso: "error" }
  | { paso: "off"; metodos: MetodoTotp[] }
  | { paso: "codigo"; factorId: string; metodos: MetodoTotp[] }
  | { paso: "alta"; factorId: string; qr: string; secreto: string; uri: string; nombre: string; metodos: MetodoTotp[] }
  | { paso: "hecho"; metodos: MetodoTotp[] };

const LONGITUD_CODIGO = 6;
const MAX_NOMBRE = 30;

export function VerificacionCuenta() {
  const t = useTranslations();
  const sb = useSupabase();
  const { refrescarYo } = useSesion();
  const { modo, avisar } = useNavCuenta();
  const { confirmar, dialogo } = useConfirmar();
  const alta = useRef({ cliente: sb, iniciada: false });
  const campoCodigo = useRef<HTMLInputElement>(null);
  const [estado, setEstado] = useState<Estado>({ paso: "cargando" });
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [verQr, setVerQr] = useState(false);
  const [enfocar, setEnfocar] = useState(0);
  const [nombreBorrador, setNombreBorrador] = useState("");

  useEffect(() => {
    if (enfocar > 0) campoCodigo.current?.focus();
  }, [enfocar]);
  const pedido = new URLSearchParams(useBusquedaUrl()).get("next");
  const next = destinoSeguro(codificarDestino(pedido));
  const destino = pedido ? next : null;
  const idioma = normalizeLocale(useLocale()) ?? "es";

  // Un fallo al leer los métodos es un error con reintento: nunca se inventa una lista
  // vacía (que pintaría «apagado» o «activada» al contrario de la realidad).
  const listarVerificados = useCallback(async (): Promise<MetodoTotp[]> => {
    if (!sb) return [];
    const { data, error: falloLista } = await sb.auth.mfa.listFactors();
    if (falloLista) throw falloLista;
    return (data?.all ?? []).filter((f) => f.status === "verified").map(desdeFactor);
  }, [sb]);

  // Vuelve a leer la realidad tras verificar o quitar: la pantalla enseña lo que hay,
  // nunca lo que se suponía al empezar la acción. Si la lectura falla, pantalla de error
  // con reintento (nunca el estado anterior) y devuelve null.
  const recargarEstado = async (): Promise<MetodoTotp[] | null> => {
    try {
      const metodos = await listarVerificados();
      if (!sb) {
        setEstado({ paso: "off", metodos });
        return metodos;
      }
      const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (nivel?.currentLevel === "aal2" && metodos.length > 0) setEstado({ paso: "hecho", metodos });
      else if (metodos.length > 0) setEstado({ paso: "codigo", factorId: metodos[0].id, metodos });
      else setEstado({ paso: "off", metodos });
      return metodos;
    } catch {
      setError("account_verificacion_preparar_fallo");
      setEstado({ paso: "error" });
      return null;
    }
  };

  const cargar = async () => {
    if (!sb) return;
    try {
      const { data: sesion } = await sb.auth.getSession();
      if (!sesion.session) {
        window.location.replace(rutaEnIdioma(`/entrar?next=${encodeURIComponent("/cuenta/verificacion?next=" + next)}`, idioma));
        return;
      }
      const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (nivel?.currentLevel === "aal2") {
        setEstado({ paso: "hecho", metodos: await listarVerificados() });
        return;
      }
      const { data: factores, error: falloLista } = await sb.auth.mfa.listFactors();
      if (falloLista) throw falloLista;
      // Un alta que se quedó a medias no se enseña ni bloquea: se retira sin tocar los verificados.
      for (const f of factores?.all ?? []) {
        if (f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
      }
      const metodos = (factores?.all ?? []).filter((f) => f.status === "verified").map(desdeFactor);
      if (metodos.length > 0) setEstado({ paso: "codigo", factorId: metodos[0].id, metodos });
      else setEstado({ paso: "off", metodos });
    } catch {
      // Sin leer la sesión, el nivel o los métodos no se inventa ningún estado:
      // error con reintento, nunca «apagado» ni «activada» al contrario.
      setError("account_verificacion_preparar_fallo");
      setEstado({ paso: "error" });
    }
  };

  useEffect(() => {
    if (alta.current.cliente !== sb) alta.current = { cliente: sb, iniciada: false };
    // StrictMode repite el efecto mientras la primera lectura sigue en marcha.
    if (!sb || alta.current.iniciada) return;
    alta.current.iniciada = true;
    void cargar();
    // cargar solo se recrea con sb/next/idioma, y el efecto ya se guarda con `iniciada`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, next, idioma, listarVerificados]);

  const reintentarCarga = () => {
    alta.current.iniciada = false;
    setError("");
    setEstado({ paso: "cargando" });
    void cargar();
  };

  // Empieza (o reinicia) un alta con el nombre pedido, sin duplicar el de otro método.
  const enrollConNombre = async (deseado: string, metodos: MetodoTotp[]) => {
    if (!sb) return null;
    const nombre = deseado.trim().slice(0, MAX_NOMBRE);
    if (metodos.some((m) => m.nombre?.trim().toLowerCase() === nombre.toLowerCase())) {
      setError("account_metodo_nombre_duplicado");
      return null;
    }
    const { data: factores, error: falloLista } = await sb.auth.mfa.listFactors();
    if (falloLista) {
      setError("account_verificacion_preparar_fallo");
      return null;
    }
    for (const f of factores?.all ?? []) {
      if (f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error: fallo } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: nombre });
    if (fallo || !data) {
      setError("account_verificacion_preparar_fallo");
      return null;
    }
    setError("");
    return { factorId: data.id, qr: data.totp.qr_code, secreto: data.totp.secret, uri: data.totp.uri, nombre };
  };

  const empezarAlta = (respaldo: boolean, metodos: MetodoTotp[]) => {
    if (!sb || ocupado) return;
    const defecto = respaldo ? t("account_metodo_n", { n: metodos.length + 1 }) : t("account_metodo_movil");
    setOcupado(true);
    void (async () => {
      try {
        const altaNueva = await enrollConNombre(defecto, metodos);
        if (altaNueva) {
          setNombreBorrador(altaNueva.nombre);
          setEstado({ paso: "alta", ...altaNueva, metodos });
        }
      } finally {
        setOcupado(false);
      }
    })();
  };

  // Cambiar el nombre a mitad del alta rehace el alta sin verificar: el nombre bueno
  // es el que queda en Supabase, y un choque de nombre no deja nada nuevo creado.
  const aplicarNombre = () => {
    if (estado.paso !== "alta" || ocupado) return;
    const nuevo = nombreBorrador.trim().slice(0, MAX_NOMBRE);
    if (!nuevo) {
      setNombreBorrador(estado.nombre);
      return;
    }
    if (nuevo.toLowerCase() === estado.nombre.trim().toLowerCase()) {
      setNombreBorrador(nuevo);
      return;
    }
    const metodos = estado.metodos;
    if (metodos.some((m) => m.nombre?.trim().toLowerCase() === nuevo.toLowerCase())) {
      setError("account_metodo_nombre_duplicado");
      setNombreBorrador(estado.nombre);
      return;
    }
    const anterior = estado;
    setOcupado(true);
    void (async () => {
      try {
        await sb?.auth.mfa.unenroll({ factorId: anterior.factorId });
        const altaNueva = await enrollConNombre(nuevo, metodos);
        if (altaNueva) {
          setNombreBorrador(altaNueva.nombre);
          setEstado({ paso: "alta", ...altaNueva, metodos });
        } else {
          // La anterior ya no existe en Supabase: su QR y factorId están muertos.
          // Se relee la realidad y la pantalla queda en el estado verdadero,
          // lista para empezar otra vez (nunca el alta borrada).
          setNombreBorrador(nuevo);
          await recargarEstado();
        }
      } finally {
        setOcupado(false);
      }
    })();
  };

  const verificar = async () => {
    if (!sb || ocupado || codigo.length !== LONGITUD_CODIGO || (estado.paso !== "alta" && estado.paso !== "codigo")) return;
    setOcupado(true);
    setError("");
    try {
      const { error: fallo } = await sb.auth.mfa.challengeAndVerify({
        factorId: estado.factorId,
        code: codigo.trim(),
      });
      if (fallo) {
        setError("account_codigo_invalido");
        setCodigo("");
        setEnfocar((n) => n + 1);
        return;
      }
      await sb.auth.refreshSession();
      const quedan = await recargarEstado();
      if (quedan === null) return;
      avisar(t("account_verif_activada"));
      refrescarYo();
    } finally {
      setOcupado(false);
    }
  };

  const copiar = (secreto: string) => {
    void navigator.clipboard.writeText(secreto);
    avisar(t("account_clave_copiada"));
  };

  // Quita métodos y vuelve a leer la realidad: si algo falló a la mitad, la pantalla
  // enseña lo que queda de verdad, no un «fuera» supuesto.
  const quitar = async (metodo: MetodoTotp | null, metodos: MetodoTotp[]) => {
    if (!sb || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      let fallo = false;
      for (const m of metodo ? [metodo] : metodos) {
        const { error: e } = await sb.auth.mfa.unenroll({ factorId: m.id });
        if (e) fallo = true;
      }
      await sb.auth.refreshSession().catch(() => undefined);
      const quedan = await recargarEstado();
      if (quedan === null) return;
      refrescarYo();
      if (fallo) setError("system_operation_failed");
      else if (metodo) avisar(t("account_metodo_quitado"));
      else if (quedan.length === 0) avisar(t("account_verificacion_quitada"));
    } finally {
      setOcupado(false);
    }
  };

  const confirmarQuitarMetodo = (metodo: MetodoTotp, indice: number) => {
    if (ocupado || estado.paso !== "hecho") return;
    void (async () => {
      const si = await confirmar({
        titulo: t("account_quitar_metodo_titulo"),
        texto: t("account_quitar_metodo_texto", { nombre: etiquetaMetodo(metodo, indice, t) }),
        aceptar: t("app_ventana_quitar"),
        peligro: true,
      });
      if (si) await quitar(metodo, estado.metodos);
    })();
  };

  const confirmarQuitarTodo = () => {
    if (ocupado || estado.paso !== "hecho") return;
    void (async () => {
      const si = await confirmar({
        titulo: t("account_quitar_verificacion_titulo"),
        texto: t("account_quitar_verificacion_confirmar"),
        aceptar: t("account_apagar_boton"),
        peligro: true,
      });
      if (si) await quitar(null, estado.metodos);
    })();
  };

  const bloqueCodigo = (titulo: string, mostrarApps: boolean) => (
    <div className="cu-bloque">
      <h2 className="cu-h2">{titulo}</h2>
      <CampoCuenta
        inputRef={campoCodigo}
        className={`cu-codigo-app${error === "account_codigo_invalido" ? " mal" : ""}`}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={LONGITUD_CODIGO}
        enterKeyHint="done"
        aria-label={t("account_verif_codigo_cab")}
        disabled={ocupado}
        value={codigo}
        onChange={(e) => {
          setCodigo(e.target.value.replace(/\D/g, "").slice(0, LONGITUD_CODIGO));
          setError("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void verificar();
          }
        }}
      />
      {error && (
        <p className="cu-error" role="alert">
          {t(error)}
        </p>
      )}
      <button
        type="button"
        className="cu-btn-app"
        disabled={codigo.length !== LONGITUD_CODIGO || ocupado}
        onClick={() => void verificar()}
      >
        {ocupado ? t("account_comprobando") : t("account_verificar")}
      </button>
      {mostrarApps && <p className="cu-mini">{t("app_cuenta_verif_apps")}</p>}
    </div>
  );

  const avisoError = error && error !== "account_codigo_invalido" ? (
    <p className="cu-error" role="alert">
      {t(error)}
    </p>
  ) : null;

  const bloqueHecho = (metodos: MetodoTotp[]) => (
    <div className="cu-secciones">
      <div className="cu-bloque">
        <h2 className="cu-h2">{t("account_verif_activada")}</h2>
        <p className="cu-frase">{t("app_cuenta_verif_activa_desc")}</p>
        {modo === "pagina" && destino && destino !== "/cuenta" && (
          <div className="cu-accion-bloque">
            <Link className="cu-btn-app" href={destino}>
              {t("account_seguir")}
            </Link>
          </div>
        )}
      </div>
      {avisoError}
      <div>
        <Grupo iconos>
          {metodos.map((metodo, i) => (
            <li key={metodo.id}>
              <div className="cu-celda con-ico">
                <Icono glifo="dosPasos" />
                <span>{etiquetaMetodo(metodo, i, t)}</span>
                {fechaMetodo(metodo, t, idioma) && <span className="valor">{fechaMetodo(metodo, t, idioma)}</span>}
                {metodos.length > 1 && (
                  <button
                    type="button"
                    disabled={ocupado}
                    aria-label={t("account_quitar_metodo_etiqueta", { nombre: etiquetaMetodo(metodo, i, t) })}
                    onClick={() => confirmarQuitarMetodo(metodo, i)}
                    style={{ color: "var(--bad)", fontWeight: 600, minHeight: 44, padding: "0 4px" }}
                  >
                    {t("app_ventana_quitar")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </Grupo>
      </div>
      <div className="cu-accion-bloque">
        <button
          type="button"
          className={`cu-btn-app${metodos.length > 1 ? " neutro" : ""}`}
          disabled={ocupado}
          onClick={() => empezarAlta(true, metodos)}
        >
          {t("account_anadir_respaldo")}
        </button>
      </div>
      <div className="cu-botones">
        <button
          type="button"
          className="cu-enlace-app"
          disabled={ocupado}
          onClick={confirmarQuitarTodo}
          style={{ color: "var(--bad)" }}
        >
          {t("account_quitar_verificacion")}
        </button>
      </div>
    </div>
  );

  let cuerpo;
  if (sb === null) {
    cuerpo = <p className="cu-mini">{t("auth_cuentas_cerradas")}</p>;
  } else if (estado.paso === "cargando") {
    cuerpo = error ? (
      <p className="cu-error" role="alert">
        {t(error)}
      </p>
    ) : (
      <Grupo>
        {[60, 40].map((ancho) => (
          <li key={ancho}>
            <div className="cu-celda">
              <span className="cu-esq" style={{ width: `${ancho}%` }} />
            </div>
          </li>
        ))}
      </Grupo>
    );
  } else if (estado.paso === "error") {
    // Leer los métodos falló: error con reintento. Nunca se pinta el estado contrario
    // («apagado» o «activada») ni el anterior como si fuera el real.
    cuerpo = (
      <div className="cu-bloque">
        <h2 className="cu-titulo-bloque">{t("account_titulo_verificacion")}</h2>
        <p className="cu-error" role="alert">{t("account_verificacion_preparar_fallo")}</p>
        <div className="cu-accion-bloque">
          <button type="button" className="cu-btn-app" onClick={reintentarCarga}>{t("account_reintentar")}</button>
        </div>
      </div>
    );
  } else if (estado.paso === "off") {
    cuerpo = (
      <div className="cu-bloque">
        <h2 className="cu-h2">{t("account_titulo_verificacion")}</h2>
        <p className="cu-frase">{t("account_verif_off_frase")}</p>
        {avisoError}
        <div className="cu-accion-bloque">
          <button type="button" className="cu-btn-app" disabled={ocupado} onClick={() => empezarAlta(false, estado.metodos)}>
            {t("account_verif_activar")}
          </button>
        </div>
      </div>
    );
  } else if (estado.paso === "alta") {
    const secreto = estado.secreto.replace(/\s/g, "");
    const secretoFormateado = secreto.replace(/(.{4})(?=.)/g, "$1 ");
    cuerpo = (
      <div className="cu-secciones">
        <div className="cu-bloque">
          <h2 className="cu-h2">{t("app_cuenta_verif_paso1")}</h2>
          <p className="cu-etiqueta">{t("account_metodo_nombre")}</p>
          <CampoCuenta
            maxLength={MAX_NOMBRE}
            disabled={ocupado}
            value={nombreBorrador}
            aria-label={t("account_metodo_nombre")}
            onChange={(e) => setNombreBorrador(e.target.value.slice(0, MAX_NOMBRE))}
            onBlur={() => aplicarNombre()}
          />
          {avisoError}
          <>
            <div className="cu-botones">
              <a className="cu-btn-app sec" href={estado.uri}>
                {t("app_dos_pasos_abrir_app")}
              </a>
              <button type="button" className="cu-btn-app neutro" onClick={() => copiar(secreto)}>
                {t("app_cuenta_verif_copiar")}
              </button>
            </div>
            <button type="button" className="cu-enlace-app" onClick={() => setVerQr((v) => !v)}>
              {verQr ? t("app_cuenta_verif_ocultar_qr") : t("app_cuenta_verif_ver_qr")}
            </button>
            {verQr && (
              <div className="cu-qr-bloque">
                <div className="cu-qr-caja">
                  {/* eslint-disable-next-line @next/next/no-img-element -- QR en data URI de Supabase */}
                  <img src={estado.qr} alt={t("account_qr_alt")} />
                </div>
                <p className="cu-secreto-app">{secretoFormateado}</p>
              </div>
            )}
          </>
        </div>
        {bloqueCodigo(t("app_cuenta_verif_paso2"), true)}
      </div>
    );
  } else if (estado.paso === "codigo") {
    cuerpo = bloqueCodigo(t("account_verif_codigo_cab"), false);
  } else {
    cuerpo = bloqueHecho(estado.metodos);
  }

  return (
    <>
      <BarraCuenta titulo={t("account_titulo_verificacion")} />
      <CuerpoCuenta>{cuerpo}</CuerpoCuenta>
      {dialogo}
    </>
  );
}
