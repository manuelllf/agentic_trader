import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { BotonCabecera, colorIconoCabecera } from "@/compartido/ui/BotonCabecera";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { Segmento } from "@/compartido/ui/Segmento";
import { Turnstile, TURNSTILE_ACTIVO } from "@/compartido/ui/Turnstile";
import { ErrorApi } from "@/compartido/api/Api";
import { esAliasValido } from "../modelo/proveedores";
import {
  claveDeError,
  falloReintentable,
  useDestinoTrasEntrar,
  useEnlaceAcceso,
  useEntrar,
  useEntrarApple,
  useEntrarGoogle,
  useEstadoRegistro,
  useRecuperar,
  useRegistrar,
  useReenviarConfirmacion,
} from "../consultas/acceso";
import { BotonesSociales, CampoAcceso, CasillaLegal, IconoCerrar } from "./PiezasAcceso";

export type ModoAcceso = "entrar" | "registrar" | "recuperar" | "enlace";

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const CLAVE = /^(?=.*\p{Lu})(?=.*[^\p{L}\p{N}\s]).{8,200}$/u;

/** Entrar, crear cuenta, recuperar y enlace al correo (R41-R44), conservando toda la lógica actual. */
export function PantallaAcceso({ modo: inicial }: { modo: ModoAcceso }) {
  const t = useTranslations();
  const router = useRouter();
  const ruta = usePathname();
  const rutaRef = useRef(ruta);
  useEffect(() => {
    rutaRef.current = ruta;
  }, [ruta]);
  const { color } = useTema();
  const zona = useSafeAreaInsets();
  const [modo, setModo] = useState<ModoAcceso>(inicial);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [sinConfirmar, setSinConfirmar] = useState(false);
  const [registrado, setRegistrado] = useState(false);
  const [enviado, setEnviado] = useState(false);

  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [ver, setVer] = useState(false);
  const [correo, setCorreo] = useState("");
  const [alias, setAlias] = useState("");
  const [edad, setEdad] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [reinicioCaptcha, setReinicioCaptcha] = useState(0);
  const gastarCaptcha = () => {
    setCaptcha("");
    setReinicioCaptcha((n) => n + 1);
  };
  const captchaListo = !TURNSTILE_ACTIVO || captcha.length > 0;

  const resolverDestino = useDestinoTrasEntrar();
  const entrar = useEntrar();
  const google = useEntrarGoogle();
  const apple = useEntrarApple();
  const registrar = useRegistrar();
  const recuperar = useRecuperar();
  const enlace = useEnlaceAcceso();
  const reenviar = useReenviarConfirmacion();
  const estado = useEstadoRegistro();
  const ocupado = entrar.isPending || google.isPending || apple.isPending || registrar.isPending || recuperar.isPending || enlace.isPending;

  const cambiar = (nuevo: ModoAcceso) => {
    setModo(nuevo);
    setError(null);
    setAviso(null);
    setSinConfirmar(false);
    setEnviado(false);
    setRegistrado(false);
    gastarCaptcha();
  };

  const irTrasEntrar = (resultado: "listo" | "dos-pasos" | "sin_confirmar") => {
    // En Android, tras Google la pantalla de vuelta ya está encima y es la única que navega.
    if (rutaRef.current.startsWith("/callback")) return;
    if (resultado === "sin_confirmar") {
      setSinConfirmar(true);
      setError(t("auth_correo_sin_confirmar"));
      return;
    }
    if (resultado === "dos-pasos") {
      router.replace("/(acceso)/dos-pasos");
      return;
    }
    void resolverDestino().then((destino) => router.replace(destino));
  };

  const errorDeEntrar = (fallo: unknown) => {
    const motivo = claveDeError(fallo);
    setError(
      t(
        motivo === "muchos"
          ? "auth_muchos_intentos"
          : motivo === "cerrado"
            ? "auth_registro_cerrado"
            : motivo === "credenciales"
              ? "auth_credenciales_incorrectas"
              : "system_signin_failed",
      ),
    );
  };

  const enviarEntrar = () => {
    if (!usuario.trim() || !clave) return;
    setError(null);
    setSinConfirmar(false);
    entrar.mutate({ usuario, clave }, { onSuccess: irTrasEntrar, onError: errorDeEntrar });
  };

  const entrarConGoogle = () => {
    setError(null);
    google.mutate(undefined, {
      onSuccess: irTrasEntrar,
      onError: (fallo) => {
        if (fallo instanceof Error && fallo.message === "oauth_cancelado") return;
        setError(t("auth_sin_proveedor"));
      },
    });
  };

  const entrarConApple = () => {
    setError(null);
    apple.mutate(undefined, {
      onSuccess: irTrasEntrar,
      onError: (fallo) => {
        if (fallo instanceof Error && fallo.message === "oauth_cancelado") return;
        setError(t("auth_sin_proveedor"));
      },
    });
  };

  const validarRegistro = (): string | null => {
    if (!CORREO.test(correo.trim())) return t("auth_completa_campos");
    if (!esAliasValido(alias.trim().toLowerCase())) return t("auth_alias_no_valido");
    const anios = Number.parseInt(edad, 10);
    if (!Number.isInteger(anios)) return t("auth_edad_no_valida");
    if (anios < 14) return t("auth_edad_minima");
    if (!CLAVE.test(clave)) return t("auth_clave_revisa");
    if (!acepta) return t("auth_completa_campos");
    return null;
  };

  const enviarRegistro = () => {
    const fallo = validarRegistro();
    setError(fallo);
    if (fallo) return;
    registrar.mutate(
      { email: correo.trim(), alias: alias.trim().toLowerCase(), clave, edad: Number.parseInt(edad, 10), acepta, turnstile: captcha },
      {
        onSuccess: () => {
          setRegistrado(true);
          gastarCaptcha();
        },
        onError: (fallo) => {
          gastarCaptcha();
          if (fallo instanceof ErrorApi && fallo.estado === 403 && TURNSTILE_ACTIVO) setError(t("auth_captcha_fallo"));
          else setError(claveDeError(fallo) === "cerrado" ? t("auth_registro_cerrado") : t("app_error_generico"));
        },
      },
    );
  };

  const enviarCorreo = () => {
    if (!CORREO.test(correo.trim())) return;
    setError(null);
    setEnviado(false);
    const hecho = () => setEnviado(true);
    if (modo === "recuperar") {
      recuperar.mutate({ email: correo, turnstile: captcha }, {
        onSuccess: () => { gastarCaptcha(); hecho(); },
        onError: (fallo) => {
          gastarCaptcha();
          setError(fallo instanceof ErrorApi && fallo.estado === 403 && TURNSTILE_ACTIVO ? t("auth_captcha_fallo") : t("app_error_generico"));
        },
      });
    } else {
      enlace.mutate(correo, {
        onSuccess: hecho,
        // Solo un fallo de red o del proveedor se enseña: lo demás responde igual que un envío hecho.
        onError: (fallo) => {
          if (falloReintentable(fallo)) setError(t("app_error_generico"));
          else hecho();
        },
      });
    }
  };

  const reenviarConfirmacion = (direccion: string) => {
    reenviar.mutate(
      { email: direccion, turnstile: captcha },
      {
        onSuccess: () => setAviso(t("auth_correo_enviado_generico")),
        onError: (fallo) => setError(fallo instanceof ErrorApi && fallo.estado === 403 && TURNSTILE_ACTIVO ? t("auth_captcha_fallo") : t("app_error_generico")),
        onSettled: gastarCaptcha,
      },
    );
  };

  const registroCerrado = estado.data?.registro_abierto === false;
  const volver = () => (router.canGoBack() ? router.back() : router.replace("/(pestanas)/liga"));
  const ojo = {
    visible: ver,
    onPress: () => setVer((v) => !v),
    etiqueta: ver ? t("auth_ocultar_contrasena") : t("auth_mostrar_contrasena"),
  };

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <View style={[styles.cabecera, { paddingTop: zona.top + 8 }]}>
        <BotonCabecera etiqueta={t("app_cuenta_cerrar")} alPulsar={volver}>
          <IconoCerrar color={colorIconoCabecera(color)} />
        </BotonCabecera>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.flex}>
        <ScrollView
          contentContainerStyle={[styles.pagina, { paddingBottom: Math.max(40, zona.bottom + 24) }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {(modo === "entrar" || modo === "registrar") && !registrado ? (
            <Segmento
              opciones={[
                { valor: "entrar", texto: t("auth_entrar") },
                { valor: "registrar", texto: t("auth_crear_cuenta") },
              ]}
              valor={modo}
              alElegir={(v) => cambiar(v)}
            />
          ) : modo === "recuperar" || modo === "enlace" ? (
            <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
              {modo === "recuperar" ? t("auth_recuperar_contrasena") : t("auth_entrar_con_enlace")}
            </Text>
          ) : null}

          {(modo === "entrar" || modo === "registrar") && !registrado && (
            <BotonesSociales ocupado={ocupado} onApple={entrarConApple} onGoogle={entrarConGoogle} />
          )}

          {modo === "entrar" && (
            <View style={styles.bloque}>
              <CampoAcceso placeholder={t("auth_usuario_email")} value={usuario} onChangeText={setUsuario} textContentType="username" autoComplete="username" />
              <CampoAcceso
                placeholder={t("auth_contrasena")}
                value={clave}
                onChangeText={setClave}
                secureTextEntry={!ver}
                textContentType="password"
                autoComplete="current-password"
                ojo={ojo}
                returnKeyType="done"
                onSubmitEditing={enviarEntrar}
              />
              <Mensaje texto={error} />
              {sinConfirmar && (
                <>
                  <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />
                  <Boton secundario texto={t("auth_reenviar_confirmacion")} onPress={() => reenviarConfirmacion(usuario)} deshabilitado={reenviar.isPending || !captchaListo} />
                </>
              )}
              {aviso ? <Text style={[styles.mini, { color: color.muted }]}>{aviso}</Text> : null}
              <Boton texto={entrar.isPending ? t("auth_entrando") : t("auth_entrar")} onPress={enviarEntrar} deshabilitado={ocupado || !usuario.trim() || !clave} />
              <View style={styles.enlaces}>
                <Pressable accessibilityRole="link" onPress={() => cambiar("recuperar")} hitSlop={8} style={styles.enlaceBtn}>
                  <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("auth_olvide_contrasena")}</Text>
                </Pressable>
                <Pressable accessibilityRole="link" onPress={() => cambiar("enlace")} hitSlop={8} style={styles.enlaceBtn}>
                  <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("auth_enlace_correo")}</Text>
                </Pressable>
              </View>
            </View>
          )}

          {modo === "registrar" && !registrado && (
            <View style={styles.bloque}>
              {registroCerrado ? <Mensaje texto={t("auth_registro_cerrado")} /> : null}
              <CampoAcceso placeholder={t("auth_email")} value={correo} onChangeText={setCorreo} keyboardType="email-address" textContentType="emailAddress" autoComplete="email" />
              <CampoAcceso placeholder={t("auth_nombre_usuario")} value={alias} onChangeText={setAlias} textContentType="username" autoComplete="username" maxLength={20} />
              <CampoAcceso
                placeholder={t("auth_contrasena")}
                value={clave}
                onChangeText={setClave}
                secureTextEntry={!ver}
                textContentType="newPassword"
                autoComplete="new-password"
                ojo={ojo}
              />
              <CampoAcceso placeholder={t("auth_edad_etiqueta")} value={edad} onChangeText={setEdad} keyboardType="number-pad" />
              <Text style={[styles.mini, { color: color.muted }]}>{t("app_cuenta_ayuda_registro")}</Text>
              <CasillaLegal marcada={acepta} onAlternar={() => setAcepta((a) => !a)} texto={t("auth_aceptacion_legal")} />
              <Mensaje texto={error} />
              <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />
              <Boton
                texto={registrar.isPending ? t("auth_creando_cuenta") : t("auth_crear_cuenta")}
                onPress={enviarRegistro}
                deshabilitado={ocupado || registroCerrado || estado.isPending || !captchaListo || !acepta}
              />
            </View>
          )}

          {modo === "registrar" && registrado && (
            <View style={styles.bloque}>
              <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("auth_cuenta_creada")}</Text>
              <Text style={[styles.frase, { color: color.ink2 }]}>{t("auth_cuenta_creada_entrada")}</Text>
              <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />
              <Boton secundario texto={t("auth_reenviar_confirmacion")} onPress={() => reenviarConfirmacion(correo)} deshabilitado={reenviar.isPending || !captchaListo} />
              {aviso ? <Text style={[styles.mini, { color: color.muted }]}>{aviso}</Text> : null}
              <Mensaje texto={error} />
              <Boton neutro texto={t("auth_volver_entrar")} onPress={() => cambiar("entrar")} />
            </View>
          )}

          {(modo === "recuperar" || modo === "enlace") && (
            <View style={styles.bloque}>
              <CampoAcceso
                placeholder={t("auth_email_cuenta")}
                value={correo}
                onChangeText={setCorreo}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="done"
                onSubmitEditing={enviarCorreo}
              />
              <Mensaje texto={error} />
              {enviado ? <Text accessibilityRole="alert" style={[styles.mini, { color: color.muted }]}>{t("auth_correo_enviado_generico")}</Text> : null}
              {modo === "recuperar" && <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />}
              <Boton
                texto={recuperar.isPending || enlace.isPending ? t("auth_enviando") : t("auth_enviar_enlace")}
                onPress={enviarCorreo}
                deshabilitado={!CORREO.test(correo.trim()) || recuperar.isPending || enlace.isPending || (modo === "recuperar" && !captchaListo)}
              />
              <Pressable accessibilityRole="link" onPress={() => cambiar("entrar")} hitSlop={8} style={styles.enlaceBtn}>
                <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("auth_volver_entrar")}</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {(google.isPending || apple.isPending) && (
        <View style={styles.cargando} pointerEvents="none">
          <ActivityIndicator color={color.muted} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  flex: { flex: 1 },
  cabecera: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingBottom: 8 },
  pagina: { paddingHorizontal: 24, paddingTop: 4, gap: 14 },
  bloque: { gap: 10 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2, marginBottom: 4 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  mini: { fontSize: 13, lineHeight: 18 },
  enlaces: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 2 },
  enlaceBtn: { minHeight: 40, justifyContent: "center" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
  cargando: { position: "absolute", top: 64, alignSelf: "center" },
});
