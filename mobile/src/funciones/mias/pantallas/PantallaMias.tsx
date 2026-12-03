import { ActivityIndicator, ScrollView, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Escudo } from "@/compartido/ui/Escudo";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Vacio } from "@/compartido/ui/Vacio";
import { useMisEstrategias } from "../consultas/estrategias";

/** Mis estrategias en lectura (pantalla 20). Sin sesión, pide entrar. */
export function PantallaMias() {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const { color } = useTema();
  const estrategias = useMisEstrategias(sesion.estado === "dentro");

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (sesion.estado === "fuera") {
    return (
      <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
        <Cabecera titulo={t("app_pestana_mias")} />
        <Vacio titulo={t("app_mias_sin_sesion_t")} texto={t("app_mias_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
      <Cabecera titulo={t("app_pestana_mias")} />
      {estrategias.isPending ? <ActivityIndicator color={color.muted} /> :
        estrategias.isError || !estrategias.data ? <Vacio titulo={t("league_error_clasificacion")} /> :
        estrategias.data.length === 0 ? <Vacio titulo={t("app_mias_vacia_t")} texto={t("app_mias_vacia_d")} /> :
        <Lista>
          {estrategias.data.map((e) => (
            <Fila
              key={e.id}
              titulo={e.nombre}
              subtitulo={e.estado}
              alPulsar={() => router.push(`/ficha/${e.id}`)}
              final={<Escudo nombre={e.nombre} color1={e.escudo.color1} color2={e.escudo.color2} iniciales={e.escudo.iniciales} />}
            />
          ))}
        </Lista>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ pagina: { padding: 20, gap: 16 } });