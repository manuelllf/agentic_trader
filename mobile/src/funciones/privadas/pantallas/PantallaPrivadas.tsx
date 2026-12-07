import { useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Campana } from "@/compartido/ui/Campana";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import type { AccionHoja } from "@/compartido/ui/HojaAcciones";
import { BotonCabecera } from "@/compartido/ui/BotonCabecera";
import { MenuFlotante } from "@/compartido/ui/MenuFlotante";
import Svg, { Path } from "react-native-svg";
import { Lista } from "@/compartido/ui/Lista";
import { Vacio } from "@/compartido/ui/Vacio";
import { useAvisosSinLeer, useYo } from "@/compartido/liga/datos";
import { useMisLigas } from "../consultas/ligas";

/** Privadas (pantalla 25): tus ligas con amigos, la invitación y el menú de «+». */
export function PantallaPrivadas() {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const { color, medidas } = useTema();
  const dentro = sesion.estado === "dentro";
  const ligas = useMisLigas(dentro);
  const yo = useYo(dentro);
  const sinLeer = useAvisosSinLeer(dentro);
  const [menu, setMenu] = useState(false);
  const puedeCrear = !!yo.data?.puede_crear_liga;

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;

  // Iconos del menú de la maqueta: entrar con código y «+» para crear.
  const acciones: AccionHoja[] = [
    {
      texto: t("app_privadas_unirme_menu"),
      onPress: () => router.push("/privadas-hojas/unirme"),
      icono: (tinta) => (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={tinta} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
          <Path d="M10 17l5-5-5-5M15 12H4" />
        </Svg>
      ),
    },
    ...(puedeCrear ? [{
      texto: t("app_privadas_crear_menu"),
      onPress: () => router.push("/privadas-hojas/crear-liga"),
      icono: (tinta: string) => (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={tinta} strokeWidth={1.9} strokeLinecap="round">
          <Path d="M12 5v14M5 12h14" />
        </Svg>
      ),
    }] : []),
  ];

  const derecha = (
    <>
      {dentro && (
        <BotonCabecera etiqueta={t("app_privadas_menu")} alPulsar={() => setMenu(true)}>
          <Svg width={24} height={24} viewBox="0 0 24 24">
            <Path d="M12 5v14M5 12h14" fill="none" stroke={Platform.OS === "android" ? color.ink : color.accent} strokeWidth={2} strokeLinecap="round" />
          </Svg>
        </BotonCabecera>
      )}
      <Campana sinLeer={sinLeer.data ?? 0} alPulsar={() => router.push("/avisos")} />
    </>
  );

  if (!dentro) {
    return (
      <PaginaNivel titulo={t("app_privadas_titulo")}>
        <Vacio titulo={t("app_privadas_sin_sesion_t")} texto={t("app_privadas_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </PaginaNivel>
    );
  }

  const lista = ligas.data;
  return (
    <>
      <PaginaNivel titulo={t("app_privadas_titulo")} derecha={derecha}>

        {/* Solo sin ligas: con alguna, la lista ya es el punto de entrada (como en la maqueta). */}
        {lista?.length === 0 && (
          <View style={[styles.bloque, { backgroundColor: color.surface, borderRadius: medidas.radiusCard }]}>
            <Text accessibilityRole="header" style={{ color: color.ink, fontSize: 17, fontWeight: "700" }}>{t("app_privadas_bloque_t")}</Text>
            <Text style={{ color: color.muted, fontSize: medidas.infoSize, lineHeight: 20 }}>{t("app_privadas_bloque_d")}</Text>
            <View style={styles.acciones}>
              {puedeCrear && <View style={styles.accion}><Boton texto={t("app_privadas_crear_menu")} onPress={() => router.push("/privadas-hojas/crear-liga")} /></View>}
              <View style={styles.accion}><Boton texto={t("app_privadas_unirme_menu")} onPress={() => router.push("/privadas-hojas/unirme")} /></View>
            </View>
          </View>
        )}

        {ligas.isPending ? <ActivityIndicator color={color.muted} style={{ paddingVertical: 24 }} /> :
          ligas.isError || !lista ? (
            <View style={{ gap: 12 }}>
              <Vacio titulo={t("app_privadas_error_carga")} texto={t("app_privadas_reintentar_d")} />
              <Boton texto={t("system_error_reintentar")} onPress={() => ligas.refetch()} />
            </View>
          ) : lista.length > 0 && (
            <Lista>
              {lista.map((liga) => (
                <Fila
                  key={liga.id}
                  fuerte
                  titulo={liga.nombre}
                  subtitulo={[
                    liga.puesto ? t("app_privadas_puesto", { n: liga.puesto }) : null,
                    liga.n_miembros <= 1 ? t("app_privadas_solo_tu") : t("app_privadas_personas", { n: liga.n_miembros }),
                  ].filter(Boolean).join(" · ")}
                  final={<Chevron />}
                  alPulsar={() => router.push(`/privadas/${liga.id}`)}
                />
              ))}
            </Lista>
          )}
      </PaginaNivel>
      <MenuFlotante visible={menu} acciones={acciones} onCerrar={() => setMenu(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  pagina: { padding: 20, gap: 16 },
  boton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  bloque: { padding: 16, gap: 8 },
  acciones: { flexDirection: "row", gap: 8, marginTop: 6 },
  accion: { flex: 1 },
  inicial: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
