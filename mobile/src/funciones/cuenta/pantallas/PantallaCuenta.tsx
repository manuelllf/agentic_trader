import { useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useIdiomaApp } from "@/compartido/idioma/Idioma";
import { useAvisosSinLeer, useYo } from "@/compartido/liga/datos";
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
import { correoOculto } from "../modelo/cuenta";
import { useDescargarMisDatos } from "./exportar";
import { Pie } from "./Marco";
import { IconoCuenta } from "./IconoCuenta";

/** Tu cuenta (pantalla 40), con el mismo orden que la web: perfil, seguridad, avisos, datos y salir. */
export function PantallaCuenta() {
  const t = useTranslations();
  const router = useRouter();
  const { idioma, preferencia, elegir } = useIdiomaApp();
  const [hojaIdioma, setHojaIdioma] = useState(false);
  const sesiones = useSesiones();
  const sesion = useSesion();
  const aviso = useToast();
  const { color } = useTema();
  const dentro = sesion.estado === "dentro";
  const yo = useYo(dentro);
  const sinLeer = useAvisosSinLeer(dentro);
  const datos = useDescargarMisDatos();

  const campana = <Campana sinLeer={sinLeer.data ?? 0} alPulsar={() => router.push("/avisos")} />;

  if (sesion.estado === "cargando") return null;
  if (!dentro) {
    return (
      <PaginaNivel titulo={t("app_cuenta_titulo")}>
        <Vacio titulo={t("app_mias_sin_sesion_t")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </PaginaNivel>
    );
  }

  const salir = async () => {
    await sesiones.cerrar();
    router.replace("/liga");
  };

  const alias = yo.data?.alias ?? "";
  const correo = sesion.estado === "dentro" ? correoOculto(sesion.sesion.user.email ?? "") : "";
  const valor = (texto: string) => <View style={styles.final}><Text numberOfLines={1} style={[styles.valor, { color: color.muted }]}>{texto}</Text><Chevron /></View>;

  return (
    <PaginaNivel titulo={t("app_cuenta_titulo")} derecha={campana}>
      {yo.isPending ? null : yo.isError || !yo.data ? (
        <Vacio titulo={t("account_error_cargar")} texto={t("account_error_reintentar")} />
      ) : (
        <View>
          {/* Perfil (maqueta `.cu-yo`): monograma gris de 56, nombre 20/600 y correo debajo. */}
          <View style={[styles.grupo, { backgroundColor: color.surface }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/cuenta/nombre")}
              style={({ pressed }) => [styles.yo, pressed && { backgroundColor: color.surface2 }]}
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
          <Pie>{t("account_pie_yo")}</Pie>

          <Grupo>
            <Lista sangria={57}>
              <Fila
                titulo={t("account_verificacion")}
                inicio={<IconoCuenta nombre="dosPasos" />}
                final={valor(yo.data.aal2 ? t("account_activada") : "")}
                alPulsar={() => router.push("/cuenta/dos-pasos")}
              />
              <Fila titulo={t("account_clave")} inicio={<IconoCuenta nombre="clave" />} alPulsar={() => router.push("/cuenta/clave")} final={<Chevron />} />
            </Lista>
          </Grupo>

          <Grupo>
            <Lista sangria={57}>
              <Fila
                titulo={t("account_avisos")}
                inicio={<IconoCuenta nombre="avisos" />}
                alPulsar={() => router.push("/cuenta/avisos")}
                final={valor(yo.data.avisos_correo ? t("app_cuenta_avisos_resumen") : t("app_cuenta_avisos_solo_push"))}
              />
              <Fila
                titulo={t("common_idioma")}
                inicio={<IconoCuenta nombre="idioma" />}
                final={valor(preferencia === "auto" ? t("app_cuenta_idioma_auto") : idioma === "en" ? t("account_idioma_en") : t("account_idioma_es"))}
                alPulsar={() => setHojaIdioma(true)}
              />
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
              <Fila titulo={t("account_borrar_cuenta")} tinta={color.bad} inicio={<IconoCuenta nombre="borrar" peligro />} alPulsar={() => router.push("/cuenta/borrar")} final={<Chevron />} />
            </Lista>
          </Grupo>
          <Pie>{t("account_descarga_pie")}</Pie>

          <Grupo>
            <Lista sangria={57}>
              <Fila titulo={t("account_metodo")} inicio={<IconoCuenta nombre="metodo" />} final={<Chevron />} alPulsar={() => router.push("/paginas/como-funciona")} />
              <Fila titulo={t("account_aprender")} inicio={<IconoCuenta nombre="aprender" />} final={<Chevron />} alPulsar={() => router.push("/paginas/aprender")} />
              <Fila titulo={t("account_legal")} inicio={<IconoCuenta nombre="legal" />} final={<Chevron />} alPulsar={() => router.push("/cuenta/legal")} />
            </Lista>
          </Grupo>

          <Grupo>
            <Text style={[styles.seccion, { color: color.muted }]}>{t("app_cuenta_web_titulo")}</Text>
            <Lista>
              <Fila titulo={t("app_cuenta_web_inicio")} final={<Chevron />} alPulsar={() => void WebBrowser.openBrowserAsync(WEB)} />
              <Fila titulo={t("app_cuenta_web_blog")} final={<Chevron />} alPulsar={() => void WebBrowser.openBrowserAsync(`${WEB}/blog`)} />
              <Fila titulo={t("app_cuenta_web_criptico")} final={<Chevron />} alPulsar={() => void WebBrowser.openBrowserAsync(`${WEB}/criptico`)} />
            </Lista>
          </Grupo>

          <Grupo>
            <Pressable accessibilityRole="button" onPress={salir} style={({ pressed }) => [styles.grupo, styles.salir, { backgroundColor: pressed ? color.surface2 : color.surface }]}>
              <Text style={{ color: color.accent, fontSize: 17, fontWeight: "400" }}>{t("account_salir")}</Text>
            </Pressable>
          </Grupo>
        </View>
      )}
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
    </PaginaNivel>
  );
}

/** Separación entre grupos de la maqueta (`.cu-grupo + .cu-grupo`: 28 px). */
function Grupo({ children }: { children: ReactNode }) {
  return <View style={styles.separacion}>{children}</View>;
}

/** La web pública: se lee en el navegador del sistema, con un toque para volver. */
const WEB = "https://vennett.app";

const styles = StyleSheet.create({
  grupo: { borderRadius: Platform.OS === "android" ? 16 : 10, overflow: "hidden" },
  separacion: { marginTop: 28 },
  yo: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 80, paddingVertical: 12, paddingHorizontal: 16 },
  mono: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  monoLetra: { fontSize: 24, fontWeight: "700" },
  yoTexto: { flex: 1, minWidth: 0 },
  yoNombre: { fontSize: 20, lineHeight: 25, fontWeight: "600" },
  yoCorreo: { marginTop: 2, fontSize: 15, lineHeight: 20 },
  final: { flexDirection: "row", alignItems: "center", gap: 8, maxWidth: 180 },
  valor: { fontSize: 17, flexShrink: 1 },
  seccion: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, marginBottom: 6 },
  salir: { minHeight: 50, alignItems: "center", justifyContent: "center" },
});
