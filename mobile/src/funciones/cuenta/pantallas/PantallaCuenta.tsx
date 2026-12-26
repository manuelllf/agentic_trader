import { useEffect, useState, type ReactNode } from "react";
import { AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "use-intl";
import { useUrlWeb } from "@/compartido/api/Api";
import { urlWeb } from "@/compartido/idioma/urlWeb";
import { useIdiomaApp } from "@/compartido/idioma/Idioma";
import { notificaciones } from "@/compartido/avisos/puerto";
import { useAvisosSinLeer, useYo } from "@/compartido/liga/datos";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useSesion, useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Campana } from "@/compartido/ui/Campana";
import { HojaAcciones } from "@/compartido/ui/HojaAcciones";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Vacio } from "@/compartido/ui/Vacio";
import { correoOculto, resumenAvisosCuenta } from "../modelo/cuenta";
import { useDescargarMisDatos } from "./exportar";
import { Pie } from "./Marco";
import { BloqueAsistentes } from "./BloqueAsistentes";
import { HojaComentarios } from "./HojaComentarios";
import { IconoCuenta } from "./IconoCuenta";

const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();
const ANDROID = Platform.OS === "android";

/** Tu cuenta (R29-R30): estilo Ajustes de iOS con perfil, panel de admin, seguridad, avisos, datos y ayuda. */
export function PantallaCuenta() {
  const t = useTranslations();
  const router = useRouter();
  const { idioma, preferencia, elegir } = useIdiomaApp();
  const [hojaIdioma, setHojaIdioma] = useState(false);
  const [hojaComentarios, setHojaComentarios] = useState(false);
  const sesiones = useSesiones();
  const cliente = useQueryClient();
  const sesion = useSesion();
  const aviso = useToast();
  const { color } = useTema();
  const dentro = sesion.estado === "dentro";
  const yo = useYo(dentro);
  const sinLeer = useAvisosSinLeer(dentro);
  const [dispositivo] = usePreferencia<"activo" | "apagado">("avisos.dispositivo", "apagado", ["activo", "apagado"]);
  const [pushDispositivo, setPushDispositivo] = useState<boolean | null>(null);
  useEffect(() => {
    if (!dentro) return;
    let vivo = true;
    void (async () => {
      try {
        const permiso = await notificaciones().permiso();
        if (vivo) setPushDispositivo(dispositivo === "activo" && permiso === "concedido");
      } catch {
        if (vivo) setPushDispositivo(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [dentro, dispositivo]);
  // Al volver del sistema o de Avisos el resumen se recalcula con el permiso actual.
  useEffect(() => {
    if (!dentro) return;
    const sub = AppState.addEventListener("change", (estado) => {
      if (estado !== "active") return;
      void notificaciones()
        .permiso()
        .then((permiso) => setPushDispositivo(dispositivo === "activo" && permiso === "concedido"))
        .catch(() => setPushDispositivo(false));
    });
    return () => sub.remove();
  }, [dentro, dispositivo]);
  const datos = useDescargarMisDatos();
  const WEB = useUrlWeb();

  const campana = <Campana sinLeer={sinLeer.data ?? 0} alPulsar={() => router.push("/avisos")} />;

  const valor = (texto: string) => (
    <View style={styles.final}>
      {texto ? <Text numberOfLines={1} style={[styles.valor, { color: color.muted }]}>{texto}</Text> : null}
      <Chevron />
    </View>
  );

  // Mismas filas con sesión y sin sesión: idioma, cómo funciona y legal no piden cuenta.
  const filaIdioma = (
    <Fila
      titulo={t("common_idioma")}
      inicio={<IconoCuenta nombre="idioma" />}
      final={valor(preferencia === "auto" ? t("app_cuenta_idioma_auto") : idioma === "en" ? t("account_idioma_en") : t("account_idioma_es"))}
      alPulsar={() => setHojaIdioma(true)}
    />
  );
  const filaComoFunciona = (
    <Fila
      titulo={t("app_cuenta_como_funciona")}
      inicio={<IconoCuenta nombre="metodo" />}
      final={<Chevron />}
      alPulsar={() => router.push("/paginas/como-funciona")}
    />
  );
  const filaLegal = (
    <Fila
      titulo={t("account_legal")}
      inicio={<IconoCuenta nombre="legal" />}
      final={<Chevron />}
      alPulsar={() => router.push("/cuenta/legal")}
    />
  );
  const hojaIdiomaEl = (
    <HojaAcciones
      visible={hojaIdioma}
      titulo={t("common_idioma")}
      acciones={[
        { texto: t("app_cuenta_idioma_auto"), onPress: () => elegir("auto") },
        { texto: t("account_idioma_es"), onPress: () => elegir("es") },
        { texto: t("account_idioma_en"), onPress: () => elegir("en") },
      ]}
      onCerrar={() => setHojaIdioma(false)}
    />
  );

  if (sesion.estado === "cargando") return null;
  if (!dentro) {
    const botonEntrar = VIDRIO ? (
      <GlassView style={styles.txtbVidrio} glassEffectStyle="regular" isInteractive>
        <Pressable accessibilityRole="button" onPress={() => router.push("/(acceso)/entrar")} style={styles.txtbInterior}>
          <Text style={[styles.txtbTexto, { color: color.accent }]}>{t("auth_entrar")}</Text>
        </Pressable>
      </GlassView>
    ) : (
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/(acceso)/entrar")}
        android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
        style={({ pressed }) => [styles.txtb, { backgroundColor: color.surface2, opacity: !ANDROID && pressed ? 0.7 : 1 }]}
      >
        <Text style={[styles.txtbTexto, { color: color.accent }]}>{t("auth_entrar")}</Text>
      </Pressable>
    );

    return (
      <PaginaNivel titulo={t("app_cuenta_titulo")} derecha={botonEntrar}>
        <Vacio titulo={t("app_cuenta_sin_sesion_t")} texto={t("app_cuenta_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
        <Grupo>
          <Lista sangria={57}>{filaIdioma}</Lista>
        </Grupo>
        <Grupo>
          <Lista sangria={57}>
            {filaComoFunciona}
            {filaLegal}
          </Lista>
        </Grupo>
        {hojaIdiomaEl}
      </PaginaNivel>
    );
  }

  const salir = async () => {
    try {
      await sesiones.cerrar();
    } catch {
      // La sesión sigue en el dispositivo: se avisa y no se mueve de aquí.
      aviso.mostrar({ texto: t("system_operation_failed") });
      return;
    }
    // Sin esto, la caché persistida mostraría datos de la cuenta anterior a la siguiente.
    cliente.clear();
    router.replace("/liga");
  };

  const alias = yo.data?.alias ?? "";
  const correo = sesion.estado === "dentro" ? correoOculto(sesion.sesion.user.email ?? "") : "";
  const claveResumen = resumenAvisosCuenta(pushDispositivo === null, pushDispositivo === true, Boolean(yo.data?.avisos_correo));

  return (
    <PaginaNivel titulo={t("app_cuenta_titulo")} derecha={campana}>
      {yo.isPending ? null : yo.isError || !yo.data ? (
        <Vacio titulo={t("account_error_cargar")} texto={t("account_error_reintentar")} />
      ) : (
        <View>
          <View style={[styles.grupo, { backgroundColor: color.surface }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/cuenta/nombre")}
              android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
              style={({ pressed }) => [styles.yo, !ANDROID && pressed && { backgroundColor: color.surface2 }]}
            >
              <View style={[styles.mono, { backgroundColor: color.accentBg }]}>
                <Text style={[styles.monoLetra, { color: color.accent }]}>{alias.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.yoTexto}>
                <Text numberOfLines={1} style={[styles.yoNombre, { color: color.ink }]}>{alias}</Text>
                <Text numberOfLines={1} style={[styles.yoCorreo, { color: color.muted }]}>{correo}</Text>
              </View>
              <Chevron />
            </Pressable>
          </View>
          <Pie>{t("app_cuenta_pie_yo")}</Pie>

          <BloqueAsistentes />

          {yo.data.admin && (
            <Grupo>
              <Lista sangria={57}>
                <Fila
                  titulo={t("app_base_panel_control")}
                  inicio={<IconoCuenta nombre="panel" />}
                  final={<Chevron />}
                  alPulsar={() =>
                    void WebBrowser.openBrowserAsync(
                      yo.data.aal2 ? `${WEB}/admin` : `${WEB}/cuenta/verificacion?next=/admin`,
                    )
                  }
                />
              </Lista>
            </Grupo>
          )}

          <Grupo>
            <Lista sangria={57}>
              <Fila
                titulo={t("account_verificacion")}
                inicio={<IconoCuenta nombre="dosPasos" />}
                final={valor(yo.data.aal2 ? t("account_activada") : "")}
                alPulsar={() => router.push("/cuenta/dos-pasos")}
              />
              <Fila
                titulo={t("account_clave")}
                inicio={<IconoCuenta nombre="clave" />}
                alPulsar={() => router.push("/cuenta/clave")}
                final={<Chevron />}
              />
            </Lista>
          </Grupo>

          <Grupo>
            <Lista sangria={57}>
              <Fila
                titulo={t("account_avisos")}
                inicio={<IconoCuenta nombre="avisos" />}
                alPulsar={() => router.push("/cuenta/avisos")}
                final={valor(claveResumen ? t(claveResumen) : "")}
              />
              {filaIdioma}
            </Lista>
          </Grupo>

          <Grupo>
            <Lista sangria={57}>
              <Fila
                titulo={datos.cargando ? t("account_preparando") : t("account_descargar_datos")}
                inicio={<IconoCuenta nombre="descargar" />}
                final={<Chevron />}
                alPulsar={() => {
                  datos.descargar().catch(() => aviso.mostrar({ texto: t("system_operation_failed") }));
                }}
              />
              <Fila
                titulo={t("account_borrar_cuenta")}
                tinta={color.bad}
                inicio={<IconoCuenta nombre="borrar" peligro />}
                alPulsar={() => router.push("/cuenta/borrar")}
                final={<Chevron />}
              />
            </Lista>
          </Grupo>

          <Grupo>
            <Lista sangria={57}>
              {filaComoFunciona}
              <Fila
                titulo={t("app_cuenta_aprender")}
                inicio={<IconoCuenta nombre="aprender" />}
                final={<Chevron />}
                alPulsar={() => router.push("/paginas/aprender")}
              />
              {filaLegal}
              <Fila
                titulo={t("account_enviar_comentarios")}
                inicio={<IconoCuenta nombre="bug" />}
                final={<Chevron />}
                alPulsar={() => setHojaComentarios(true)}
              />
            </Lista>
          </Grupo>

          <Grupo>
            <Text style={[styles.seccion, { color: color.muted }]}>{t("app_cuenta_web_titulo")}</Text>
            <Lista>
              <Fila titulo={t("app_cuenta_web_inicio")} final={<Chevron />} alPulsar={() => void WebBrowser.openBrowserAsync(urlWeb(WEB, idioma, "/"))} />
              <Fila titulo={t("app_cuenta_web_blog")} final={<Chevron />} alPulsar={() => void WebBrowser.openBrowserAsync(urlWeb(WEB, idioma, "/blog"))} />
              <Fila titulo={t("app_cuenta_web_criptico")} final={<Chevron />} alPulsar={() => void WebBrowser.openBrowserAsync(urlWeb(WEB, idioma, "/criptico"))} />
            </Lista>
          </Grupo>

          <Grupo>
            <View style={[styles.grupo, { backgroundColor: color.surface }]}>
              <Pressable
                accessibilityRole="button"
                onPress={salir}
                android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
                style={({ pressed }) => [styles.salir, !ANDROID && pressed && { backgroundColor: color.surface2 }]}
              >
                <Text style={[styles.salirTexto, { color: color.accent }]}>{t("account_salir")}</Text>
              </Pressable>
            </View>
          </Grupo>
        </View>
      )}
      {hojaIdiomaEl}
      <HojaComentarios visible={hojaComentarios} onCerrar={() => setHojaComentarios(false)} />
    </PaginaNivel>
  );
}

/** Separación entre grupos de la maqueta (`.gr` margin-top: 26 px). */
function Grupo({ children }: { children: ReactNode }) {
  return <View style={styles.separacion}>{children}</View>;
}

const styles = StyleSheet.create({
  grupo: { borderRadius: ANDROID ? 16 : 14, overflow: "hidden" },
  separacion: { marginTop: 26 },
  yo: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 80, paddingVertical: 12, paddingHorizontal: 16 },
  mono: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  monoLetra: { fontSize: 24, fontWeight: "600" },
  yoTexto: { flex: 1, minWidth: 0 },
  yoNombre: { fontSize: 20, lineHeight: 25, fontWeight: "600" },
  yoCorreo: { marginTop: 2, fontSize: 15, lineHeight: 20 },
  final: { flexDirection: "row", alignItems: "center", gap: 8, maxWidth: 180 },
  valor: { fontSize: 16, flexShrink: 1, fontVariant: ["tabular-nums"] },
  seccion: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, marginBottom: 6 },
  salir: { minHeight: 50, alignItems: "center", justifyContent: "center" },
  salirTexto: { fontSize: 17, fontWeight: "400" },
  txtbVidrio: { height: 40, borderRadius: 20 },
  txtbInterior: { flex: 1, paddingHorizontal: 15, alignItems: "center", justifyContent: "center" },
  txtb: { height: 40, paddingHorizontal: 15, borderRadius: 20, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  txtbTexto: { fontSize: 15, fontWeight: "600" },
});
