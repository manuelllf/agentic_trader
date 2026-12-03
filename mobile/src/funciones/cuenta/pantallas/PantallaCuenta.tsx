import { ActivityIndicator, ScrollView, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesiones, useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Cabecera } from "@/compartido/ui/Cabecera";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Vacio } from "@/compartido/ui/Vacio";
import { useYo } from "../consultas/yo";

/** Cuenta en lectura (pantalla 40): alias y plan. Cerrar sesión es la única acción. */
export function PantallaCuenta() {
  const t = useTranslations();
  const router = useRouter();
  const sesiones = useSesiones();
  const sesion = useSesion();
  const { color } = useTema();
  const yo = useYo(sesion.estado === "dentro");

  const salir = async () => {
    await sesiones.cerrar();
    router.replace("/liga");
  };

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (sesion.estado === "fuera") {
    return (
      <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
        <Cabecera titulo={t("common_cuenta")} />
        <Vacio titulo={t("app_mias_sin_sesion_t")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={[styles.pagina, { backgroundColor: color.bg }]}>
      <Cabecera titulo={yo.data?.alias ?? t("common_cuenta")} />
      {yo.isPending ? <ActivityIndicator color={color.muted} /> :
        yo.isError || !yo.data ? <Vacio titulo={t("app_error_generico")} /> :
        <Lista>
          <Fila titulo={t("auth_nombre_usuario")} subtitulo={yo.data.alias} />
          <Fila titulo={t("app_cuenta_plan")} subtitulo={yo.data.plan === "pro" ? t("app_cuenta_plan_pro") : t("app_cuenta_plan_gratis")} />
        </Lista>}
      <Boton texto={t("app_cuenta_salir")} onPress={salir} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({ pagina: { padding: 20, gap: 16 } });
