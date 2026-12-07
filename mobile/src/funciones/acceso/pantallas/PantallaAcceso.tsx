import { useState, type ComponentProps, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { BotonCabecera, colorIconoCabecera } from "@/compartido/ui/BotonCabecera";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { Marca } from "@/compartido/ui/Marca";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { Turnstile, TURNSTILE_ACTIVO } from "@/compartido/ui/Turnstile";
import { ErrorApi } from "@/compartido/api/Api";
import { APPLE_ACTIVO, GOOGLE_ACTIVO, esAliasValido } from "../modelo/proveedores";
import {
  claveDeError, useEnlaceAcceso, useEntrar, useEntrarApple, useEntrarGoogle, useEstadoRegistro, useRecuperar, useRegistrar, useReenviarConfirmacion,
} from "../consultas/acceso";

export type ModoAcceso = "entrar" | "registrar" | "recuperar" | "enlace";

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
const CLAVE = /^(?=.*\p{Lu})(?=.*[^\p{L}\p{N}\s]).{8,200}$/u;

/**
 * Entrar, crear cuenta, recuperar y entrar con un enlace, en una sola pantalla como en la maqueta.
 * Los proveedores y los pasos de la web (correo sin confirmar, reenvío, registro cerrado) están aquí.
 */
export function PantallaAcceso({ modo: inicial }: { modo: ModoAcceso }) {
  const t = useTranslations();
  const router = useRouter();
  const { color, medidas } = useTema();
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
  // Token de Turnstile: vale una sola vez, así que tras cada envío se gasta y el widget se recarga.
  const [captcha, setCaptcha] = useState("");
  const [reinicioCaptcha, setReinicioCaptcha] = useState(0);
  const gastarCaptcha = () => { setCaptcha(""); setReinicioCaptcha((n) => n + 1); };
  const captchaListo = !TURNSTILE_ACTIVO || captcha.length > 0;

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
    setModo(nuevo); setError(null); setAviso(null); setSinConfirmar(false); setEnviado(false); setRegistrado(false);
    gastarCaptcha();
  };

  const irTrasEntrar = (resultado: "listo" | "dos-pasos" | "sin_confirmar") => {
    if (resultado === "sin_confirmar") { setSinConfirmar(true); setError(t("auth_correo_sin_confirmar")); return; }
    router.replace(resultado === "dos-pasos" ? "/(acceso)/dos-pasos" : "/liga");
  };

  const errorDeEntrar = (fallo: unknown) => {
    const motivo = claveDeError(fallo);
    setError(t(motivo === "muchos" ? "auth_muchos_intentos" : motivo === "cerrado" ? "auth_registro_cerrado" : motivo === "credenciales" ? "auth_credenciales_incorrectas" : "system_signin_failed"));
  };

  const enviarEntrar = () => {
    if (!usuario.trim() || !clave) return;
    setError(null); setSinConfirmar(false);
    entrar.mutate({ usuario, clave }, { onSuccess: irTrasEntrar, onError: errorDeEntrar });
  };

  const entrarConGoogle = () => {
    setError(null);
    google.mutate(undefined, {
      onSuccess: irTrasEntrar,
      onError: (fallo) => {
        // Cancelar la ventana de Google no es un error que enseñar.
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

  const requisitos = [
    [t("auth_req_longitud"), clave.length >= 8],
    [t("auth_req_mayuscula"), /\p{Lu}/u.test(clave)],
    [t("auth_req_simbolo"), /[^\p{L}\p{N}\s]/u.test(clave)],
  ] as const;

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
        onSuccess: () => { setRegistrado(true); gastarCaptcha(); },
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
    const hecho = () => { setEnviado(true); };
    if (modo === "recuperar") {
      recuperar.mutate({ email: correo, turnstile: captcha }, { onSettled: () => { gastarCaptcha(); hecho(); } });
    } else {
      enlace.mutate(correo, { onSettled: hecho });
    }
  };

  const reenviarConfirmacion = (direccion: string) => {
    reenviar.mutate({ email: direccion, turnstile: captcha }, {
      onSuccess: () => setAviso(t("auth_correo_enviado_generico")),
      onError: (fallo) => setError(fallo instanceof ErrorApi && fallo.estado === 403 && TURNSTILE_ACTIVO ? t("auth_captcha_fallo") : t("app_error_generico")),
      onSettled: gastarCaptcha,
    });
  };

  const registroCerrado = estado.data?.registro_abierto === false;

  const volver = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(pestanas)/liga");
  };

  return (
    <View style={[styles.raiz, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <View style={[styles.cabecera, { paddingTop: zona.top + 8 }]}>
        <BotonCabecera etiqueta={t("app_volver")} alPulsar={volver}>
          <Svg width={22} height={22} viewBox="0 0 24 24">
            <Path d="M15 5l-7 7 7 7" fill="none" stroke={colorIconoCabecera(color)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </BotonCabecera>
        <View style={styles.marcaCentro} pointerEvents="none">
          <Marca alto={17} />
        </View>
        <View style={styles.hueco} />
      </View>
      <ScrollView contentContainerStyle={styles.pagina} keyboardShouldPersistTaps="handled">
        {modo === "entrar" || modo === "registrar" ? (
          <Segmento modo={modo} onCambiar={cambiar} entrar={t("auth_entrar")} crear={t("auth_crear_cuenta")} />
        ) : (
          <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>
            {modo === "recuperar" ? t("auth_recuperar_contrasena") : t("auth_entrar_con_enlace")}
          </Text>
        )}

        {(modo === "entrar" || modo === "registrar") && !registrado && (
          <>
            {GOOGLE_ACTIVO && (
              <BotonSocial
                texto={t("auth_continuar_google")}
                onPress={entrarConGoogle}
                deshabilitado={ocupado}
                icono={<Google />}
              />
            )}
            {APPLE_ACTIVO && (
              <BotonSocial texto={t("auth_continuar_apple")} onPress={entrarConApple} deshabilitado={ocupado} icono={<Manzana />} />
            )}
            {(GOOGLE_ACTIVO || APPLE_ACTIVO) && <Separador texto={t("auth_o")} />}
          </>
        )}

        {modo === "entrar" && (
          <>
            <View style={styles.campos}>
              <Caja placeholder={t("auth_usuario_email")} value={usuario} onChangeText={setUsuario} textContentType="username" autoComplete="username" />
              <Caja
                placeholder={t("auth_contrasena")}
                value={clave}
                onChangeText={setClave}
                secureTextEntry={!ver}
                textContentType="password"
                autoComplete="current-password"
                ojo={{ visible: ver, onPress: () => setVer(!ver), etiqueta: ver ? t("auth_ocultar_contrasena") : t("auth_mostrar_contrasena") }}
                onSubmitEditing={enviarEntrar}
              />
            </View>
            <Mensaje texto={error} />
            {sinConfirmar && (
              <>
                <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />
                <BotonAcceso texto={t("auth_reenviar_confirmacion")} onPress={() => reenviarConfirmacion(usuario)} tinte deshabilitado={reenviar.isPending || !captchaListo} />
              </>
            )}
            {aviso && <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{aviso}</Text>}
            <BotonAcceso texto={entrar.isPending ? t("auth_entrando") : t("auth_entrar")} onPress={enviarEntrar} principal deshabilitado={ocupado || !usuario.trim() || !clave} />
            <View style={styles.enlaces}>
              <Pressable accessibilityRole="link" onPress={() => cambiar("recuperar")} hitSlop={8} style={styles.enlaceBoton}>
                <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("auth_olvide_contrasena")}</Text>
              </Pressable>
              <Pressable accessibilityRole="link" onPress={() => cambiar("enlace")} hitSlop={8} style={styles.enlaceBoton}>
                <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("auth_enlace_correo")}</Text>
              </Pressable>
            </View>
          </>
        )}

        {modo === "registrar" && !registrado && (
          <>
            {registroCerrado ? <Mensaje texto={t("auth_registro_cerrado")} /> : null}
            <View style={styles.campos}>
              <Caja placeholder={t("auth_email")} value={correo} onChangeText={setCorreo} keyboardType="email-address" textContentType="emailAddress" autoComplete="email" />
              <Caja placeholder={t("auth_nombre_usuario")} value={alias} onChangeText={setAlias} textContentType="username" autoComplete="username" maxLength={20} />
              <Caja placeholder={t("auth_edad_etiqueta")} value={edad} onChangeText={setEdad} keyboardType="number-pad" />
              <Caja
                placeholder={t("auth_contrasena")}
                value={clave}
                onChangeText={setClave}
                secureTextEntry={!ver}
                textContentType="newPassword"
                autoComplete="new-password"
                ojo={{ visible: ver, onPress: () => setVer(!ver), etiqueta: ver ? t("auth_ocultar_contrasena") : t("auth_mostrar_contrasena") }}
              />
            </View>
            <Text style={[styles.ayuda, { color: color.muted, fontSize: medidas.infoSize }]}>{t("app_acceso_ayuda_registro")}</Text>
            <View style={styles.requisitos}>
              {requisitos.map(([texto, cumple]) => (
                <Text key={texto} style={{ color: cumple ? color.good : color.muted, fontSize: medidas.infoSize }}>
                  {cumple ? "✓ " : "○ "}{texto}
                </Text>
              ))}
            </View>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: acepta }} onPress={() => setAcepta(!acepta)} style={[styles.acepta, { backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}>
              <View style={[styles.marca, { borderColor: color.muted, backgroundColor: acepta ? color.btn : "transparent" }]} />
              <View style={{ flex: 1 }}>
                <Legal texto={t("auth_aceptacion_legal")} />
              </View>
            </Pressable>
            <Mensaje texto={error} />
            <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />
            <BotonAcceso
              texto={registrar.isPending ? t("auth_creando_cuenta") : t("auth_crear_cuenta")}
              onPress={enviarRegistro}
              principal
              deshabilitado={ocupado || registroCerrado || estado.isPending || !captchaListo}
            />
          </>
        )}

        {modo === "registrar" && registrado && (
          <View style={styles.hecho}>
            <Text accessibilityRole="header" style={[styles.titulo, { color: color.ink }]}>{t("auth_cuenta_creada")}</Text>
            <Text style={{ color: color.ink2, fontSize: 17, lineHeight: 22 }}>{t("auth_cuenta_creada_entrada")}</Text>
            <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />
            <BotonAcceso texto={t("auth_reenviar_confirmacion")} onPress={() => reenviarConfirmacion(correo)} tinte deshabilitado={reenviar.isPending || !captchaListo} />
            {aviso && <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{aviso}</Text>}
            <Mensaje texto={error} />
            <BotonAcceso texto={t("auth_volver_entrar")} onPress={() => cambiar("entrar")} />
          </View>
        )}

        {(modo === "recuperar" || modo === "enlace") && (
          <>
            <View style={styles.campos}>
              <Caja placeholder={t("auth_email_cuenta")} value={correo} onChangeText={setCorreo} keyboardType="email-address" textContentType="emailAddress" autoComplete="email" />
            </View>
            <Mensaje texto={error} />
            {enviado && <Text accessibilityRole="alert" style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 18 }}>{t("auth_correo_enviado_generico")}</Text>}
            {modo === "recuperar" && <Turnstile alCambiar={setCaptcha} reinicio={reinicioCaptcha} />}
            <BotonAcceso
              texto={(recuperar.isPending || enlace.isPending) ? t("auth_enviando") : t("auth_enviar_enlace")}
              onPress={enviarCorreo}
              principal
              deshabilitado={!CORREO.test(correo.trim()) || recuperar.isPending || enlace.isPending || (modo === "recuperar" && !captchaListo)}
            />
            <View style={styles.enlaces}>
              <Pressable accessibilityRole="link" onPress={() => cambiar("entrar")} hitSlop={8} style={styles.enlaceBoton}>
                <Text style={[styles.enlaceTexto, { color: color.accent }]}>{t("auth_volver_entrar")}</Text>
              </Pressable>
            </View>
          </>
        )}

        {(modo === "entrar" || modo === "registrar") && !registrado && (
          <View style={styles.pie}>
            <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>
              {modo === "entrar" ? t("auth_sin_cuenta_pregunta") : t("auth_con_cuenta_pregunta")}
            </Text>
            <Pressable accessibilityRole="link" onPress={() => cambiar(modo === "entrar" ? "registrar" : "entrar")} hitSlop={8}>
              <Text style={{ color: color.accent, fontWeight: "600", fontSize: medidas.infoSize }}>
                {modo === "entrar" ? t("auth_crear_cuenta") : t("auth_entrar")}
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
      {(google.isPending || apple.isPending) && <ActivityIndicator style={styles.cargando} color={color.muted} />}
    </View>
  );
}

function Segmento({ modo, onCambiar, entrar, crear }: { modo: "entrar" | "registrar"; onCambiar: (m: ModoAcceso) => void; entrar: string; crear: string }) {
  const { color, medidas } = useTema();
  const opciones = [["entrar", entrar], ["registrar", crear]] as const;
  return (
    <View style={[styles.segmento, { backgroundColor: color.surface2, borderRadius: 9 }]} accessibilityRole="tablist">
      {opciones.map(([clave, texto]) => {
        const activa = modo === clave;
        return (
          <Pressable
            key={clave}
            accessibilityRole="tab"
            accessibilityState={{ selected: activa }}
            onPress={() => onCambiar(clave)}
            style={[styles.segmentoOpcion, { backgroundColor: activa ? color.raised : "transparent", borderRadius: 7 }]}
          >
            <Text style={{ color: activa ? color.ink : color.muted, fontWeight: "600", fontSize: medidas.infoSize }}>{texto}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function BotonSocial({ texto, onPress, deshabilitado, icono }: { texto: string; onPress: () => void; deshabilitado: boolean; icono: ReactNode }) {
  const { color, medidas } = useTema();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={deshabilitado}
      onPress={onPress}
      style={[styles.social, { backgroundColor: color.surface, borderRadius: medidas.controlRadius, opacity: deshabilitado ? 0.5 : 1 }]}
    >
      {icono}
      <Text style={{ color: color.ink, fontSize: 17, fontWeight: "600" }}>{texto}</Text>
    </Pressable>
  );
}

function Separador({ texto }: { texto: string }) {
  const { color, medidas } = useTema();
  return (
    <View style={styles.separador}>
      <View style={[styles.linea, { backgroundColor: color.line }]} />
      <Text style={{ color: color.muted, fontSize: medidas.infoSize }}>{texto}</Text>
      <View style={[styles.linea, { backgroundColor: color.line }]} />
    </View>
  );
}

type Ojo = { visible: boolean; onPress: () => void; etiqueta: string };

/** Campo de la maqueta: una caja de superficie de 52 px, sin etiqueta encima. */
function Caja({ ojo, ...resto }: ComponentProps<typeof TextInput> & { ojo?: Ojo }) {
  const { color, medidas } = useTema();
  return (
    <View style={[styles.caja, { backgroundColor: color.surface, borderRadius: medidas.controlRadius }]}>
      <TextInput
        placeholderTextColor={color.muted}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.input, { color: color.ink, fontSize: medidas.controlFont }]}
        {...resto}
      />
      {ojo ? (
        <Pressable accessibilityRole="button" accessibilityLabel={ojo.etiqueta} onPress={ojo.onPress} hitSlop={8} style={styles.ojo}>
          <Ojos tachado={ojo.visible} color={color.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function BotonAcceso({ texto, onPress, principal = false, tinte = false, deshabilitado = false }: { texto: string; onPress: () => void; principal?: boolean; tinte?: boolean; deshabilitado?: boolean }) {
  const { color, medidas } = useTema();
  const fondo = principal ? color.btn : tinte ? color.accentBg : color.surface;
  const tinta = principal ? color.btnInk : color.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: deshabilitado }}
      disabled={deshabilitado}
      onPress={onPress}
      style={[styles.boton, { backgroundColor: fondo, borderRadius: medidas.controlRadius, opacity: deshabilitado ? 0.45 : 1 }]}
    >
      <Text style={{ color: tinta, fontSize: 17, fontWeight: "600" }}>{texto}</Text>
    </Pressable>
  );
}

/** Texto legal con enlaces: «Acepto los <terms>términos</terms> y he leído la <privacy>…</privacy>». */
function Legal({ texto }: { texto: string }) {
  const router = useRouter();
  const { color, medidas } = useTema();
  const partes = texto.split(/(<terms>.*?<\/terms>|<privacy>.*?<\/privacy>)/g).filter(Boolean);
  return (
    <Text style={{ color: color.ink2, fontSize: medidas.infoSize, lineHeight: 20 }}>
      {partes.map((p, i) => {
        const terminos = /^<terms>(.*)<\/terms>$/.exec(p);
        const privacidad = /^<privacy>(.*)<\/privacy>$/.exec(p);
        if (terminos) return <Text key={i} accessibilityRole="link" onPress={() => router.push("/paginas/legal/terminos")} style={{ color: color.accent, fontWeight: "600" }}>{terminos[1]}</Text>;
        if (privacidad) return <Text key={i} accessibilityRole="link" onPress={() => router.push("/paginas/legal/privacidad")} style={{ color: color.accent, fontWeight: "600" }}>{privacidad[1]}</Text>;
        return <Text key={i}>{p}</Text>;
      })}
    </Text>
  );
}

function Google() {
  return (
    <Svg width={18} height={18} viewBox="0 0 18 18">
      <Path fill="#4285F4" d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8c-.2 1.1-.8 2-1.7 2.6v2.2h2.8c1.6-1.5 2.7-3.7 2.7-6.4z" />
      <Path fill="#34A853" d="M9 18c2.4 0 4.4-.8 5.9-2.2l-2.8-2.2c-.8.5-1.8.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8H1v2.3C2.5 15.9 5.5 18 9 18z" />
      <Path fill="#FBBC05" d="M3.9 10.7c-.2-.5-.3-1.1-.3-1.7s.1-1.2.3-1.7V5H1C.4 6.2 0 7.6 0 9s.4 2.8 1 4l2.9-2.3z" />
      <Path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6C13.4.9 11.3 0 9 0 5.5 0 2.5 2.1 1 5l2.9 2.3C4.6 5.2 6.6 3.6 9 3.6z" />
    </Svg>
  );
}

function Manzana() {
  const { color } = useTema();
  return (
    <Svg width={16} height={18} viewBox="0 0 17 20">
      <Path fill={color.ink} d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1ZM11.6 3c.7-.8 1.2-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4Z" />
    </Svg>
  );
}

function Ojos({ tachado, color }: { tachado: boolean; color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7}>
      <Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <Path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
      {tachado ? <Path d="m3 3 18 18" /> : null}
    </Svg>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  cabecera: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 8 },
  marcaCentro: { position: "absolute", left: 0, right: 0, bottom: 8, height: 44, alignItems: "center", justifyContent: "center" },
  hueco: { width: 44, height: 44 },
  pagina: { padding: 20, paddingTop: 8, gap: 14 },
  titulo: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.3 },
  segmento: { flexDirection: "row", padding: 2, height: 36 },
  segmentoOpcion: { flex: 1, alignItems: "center", justifyContent: "center" },
  social: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 52 },
  separador: { flexDirection: "row", alignItems: "center", gap: 12 },
  linea: { flex: 1, height: StyleSheet.hairlineWidth },
  campos: { gap: 8 },
  caja: { flexDirection: "row", alignItems: "center", height: 52, paddingLeft: 16, paddingRight: 4 },
  input: { flex: 1, height: 52 },
  ojo: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  boton: { minHeight: 52, alignItems: "center", justifyContent: "center", paddingHorizontal: 20 },
  enlaces: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  enlaceBoton: { minHeight: 44, justifyContent: "center" },
  enlaceTexto: { fontSize: 16, fontWeight: "600" },
  ayuda: { paddingHorizontal: 4, lineHeight: 18 },
  requisitos: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 4 },
  acepta: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 44 },
  marca: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  hecho: { gap: 14, paddingTop: 12 },
  pie: { flexDirection: "row", justifyContent: "center", gap: 6, flexWrap: "wrap", marginTop: 8 },
  cargando: { position: "absolute", top: 12, alignSelf: "center" },
});
