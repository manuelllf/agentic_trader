import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Chevron } from "@/compartido/ui/Fila";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { useListaAvisos, useMarcarLeidos, type AvisoApp } from "../consultas/avisos";
import { cuando, textoAviso } from "../avisos/textoAviso";

const ANDROID = Platform.OS === "android";

/** Hoja de avisos (R27): filas sobre la hoja, enlace para ver más y acceso a cómo te avisamos. */
export function PantallaAvisos() {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const sesion = useSesion();
  const dentro = sesion.estado === "dentro";
  const lista = useListaAvisos(dentro);
  const marcar = useMarcarLeidos();
  const marcado = useRef(false);
  const [todos, setTodos] = useState(false);

  useEffect(() => {
    if (!marcado.current && lista.data && lista.data.sin_leer > 0) {
      marcado.current = true;
      marcar.mutate();
    }
  }, [lista.data, marcar]);

  if (sesion.estado === "cargando" || (dentro && lista.isPending)) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <View style={{ gap: 12, paddingVertical: 8 }}>
          <Esqueleto alto={64} ancho="100%" />
          <Esqueleto alto={64} ancho="100%" />
          <Esqueleto alto={64} ancho="100%" />
        </View>
      </PaginaDetalle>
    );
  }

  if (!dentro) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <Vacio titulo={t("app_liga_avisos_sin_sesion_t")} texto={t("app_liga_avisos_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.replace("/(acceso)/entrar")} />
      </PaginaDetalle>
    );
  }

  if (lista.isError || !lista.data) {
    return (
      <PaginaDetalle hoja titulo={t("app_avisos")}>
        <Vacio titulo={t("league_error_clasificacion")} />
        <Boton texto={t("system_error_reintentar")} onPress={() => lista.refetch()} />
      </PaginaDetalle>
    );
  }

  const avisos = lista.data.avisos.filter((a) => textoAviso(a, t, locale) !== null);
  const ahora = new Date();
  const visibles = todos ? avisos : avisos.slice(0, 4);
  const restantes = avisos.length - 4;
  const ripple = ANDROID ? { color: color.accentBg, borderless: false } : undefined;

  return (
    <PaginaDetalle hoja titulo={t("app_avisos")}>
      {avisos.length === 0 ? (
        <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_liga_avisos_vacio")}</Text>
      ) : (
        <View>
          {visibles.map((a, i) => (
            <FilaAviso
              key={a.id}
              aviso={a}
              ahora={ahora}
              primera={i === 0}
              onPress={() => router.push(`/avisos/${a.id}`)}
            />
          ))}
          {restantes > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setTodos(!todos)}
              hitSlop={6}
              style={({ pressed }) => [styles.enlace, !ANDROID && pressed && styles.pulsado]}
            >
              <Text style={[styles.enlaceTexto, { color: color.accent }]}>
                {todos ? t("app_liga_avisos_ver_menos") : t("app_liga_avisos_ver_mas", { n: restantes })}
              </Text>
            </Pressable>
          )}
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/cuenta/avisos")}
        android_ripple={ripple}
        style={({ pressed }) => [
          styles.filaComo,
          { borderTopColor: color.line },
          !ANDROID && pressed && styles.pulsado,
        ]}
      >
        <Text style={[styles.comoTexto, { color: color.ink }]}>{t("app_liga_avisos_como")}</Text>
        <Chevron />
      </Pressable>
    </PaginaDetalle>
  );
}

function FilaAviso({
  aviso,
  ahora,
  primera,
  onPress,
}: {
  aviso: AvisoApp;
  ahora: Date;
  primera: boolean;
  onPress: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const texto = textoAviso(aviso, t, locale);
  if (!texto) return null;
  const ripple = ANDROID ? { color: color.accentBg, borderless: false } : undefined;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      android_ripple={ripple}
      style={({ pressed }) => [
        styles.aviso,
        !primera && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
        !ANDROID && pressed && styles.pulsado,
      ]}
    >
      <View style={styles.cuerpo}>
        <Text style={[styles.titulo, { color: color.ink }]}>{texto.titulo}</Text>
        <Text numberOfLines={2} style={[styles.texto, { color: color.muted }]}>{texto.texto}</Text>
        <Text style={[styles.cuando, { color: color.muted }]}>{cuando(aviso.creado, ahora, locale)}</Text>
      </View>
      <Chevron />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500", paddingVertical: 8 },
  aviso: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 10 },
  cuerpo: { flex: 1, gap: 2, minWidth: 0 },
  titulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  texto: { fontSize: 15, lineHeight: 20 },
  cuando: { fontSize: 13, lineHeight: 18, marginTop: 1 },
  enlace: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
  filaComo: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth },
  comoTexto: { fontSize: 17, lineHeight: 22 },
  pulsado: { opacity: 0.7 },
});
