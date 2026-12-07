import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Vacio } from "@/compartido/ui/Vacio";
import { useListaAvisos, useMarcarLeidos, type AvisoApp } from "../consultas/avisos";
import { cuando, textoAviso } from "../avisos/textoAviso";

/** Lista de avisos (pantalla 38). Al abrirla se marcan como leídos, como en la web. */
export function PantallaAvisos() {
  const t = useTranslations();
  const router = useRouter();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const sesion = useSesion();
  const lista = useListaAvisos(sesion.estado === "dentro");
  const marcar = useMarcarLeidos();
  const marcado = useRef(false);
  const [todos, setTodos] = useState(false);

  useEffect(() => {
    if (!marcado.current && lista.data && lista.data.sin_leer > 0) {
      marcado.current = true;
      marcar.mutate();
    }
  }, [lista.data, marcar]);

  if (lista.isPending) return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (lista.isError || !lista.data) return <Vacio titulo={t("league_error_clasificacion")} />;
  const avisos = lista.data.avisos.filter((a) => textoAviso(a, t, locale) !== null);
  const ahora = new Date();

  return (
    <PaginaDetalle hoja titulo={t("app_avisos")}>
      {avisos.length === 0 ? (
        <Vacio titulo={t("app_avisos_vacio_t")} texto={t("app_avisos_vacio_d")} />
      ) : (
        <View style={{ gap: 16 }}>
          {/* Maqueta: los avisos van sobre la hoja, sin tarjeta, separados por una línea. */}
          <View>
            {(todos ? avisos : avisos.slice(0, 4)).map((a, i) => (
              <FilaAviso key={a.id} aviso={a} ahora={ahora} primera={i === 0} onPress={() => router.push(`/avisos/${a.id}`)} />
            ))}
          </View>
          {avisos.length > 4 && (
            <Lista>
              <Fila titulo={todos ? t("avisos_ver_menos") : t("avisos_ver_mas", { n: avisos.length - 4 })} alPulsar={() => setTodos(!todos)} />
            </Lista>
          )}
        </View>
      )}
      <Lista>
        <Fila titulo={t("avisos_como")} alPulsar={() => router.push("/cuenta/avisos")} final={<Chevron />} />
      </Lista>
    </PaginaDetalle>
  );
}

function FilaAviso({ aviso, ahora, primera, onPress }: { aviso: AvisoApp; ahora: Date; primera: boolean; onPress: () => void }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const { color } = useTema();
  const texto = textoAviso(aviso, t, locale);
  if (!texto) return null;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.aviso, pressed && { backgroundColor: color.surface2 }]}>
      {!primera && <View style={[styles.separador, { backgroundColor: color.line }]} />}
      <View style={[styles.punto, { backgroundColor: aviso.leido ? "transparent" : color.accent }]} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: color.ink, fontSize: 17, lineHeight: 22, fontWeight: "600" }}>{texto.titulo}</Text>
        <Text numberOfLines={2} style={{ color: color.muted, fontSize: 15, lineHeight: 20 }}>{texto.texto}</Text>
        <Text style={{ color: color.muted, fontSize: 13, lineHeight: 18 }}>{cuando(aviso.creado, ahora, locale)}</Text>
      </View>
      <Chevron />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  aviso: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 64, paddingVertical: 10 },
  separador: { position: "absolute", top: 0, left: 16, right: 0, height: StyleSheet.hairlineWidth },
  punto: { width: 8, height: 8, borderRadius: 4, alignSelf: "flex-start", marginTop: 8 },
});
