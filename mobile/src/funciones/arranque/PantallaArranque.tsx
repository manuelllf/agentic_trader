import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useQuery } from "@tanstack/react-query";
import { pedirConfigApp } from "@/compartido/red/configApp";
import { useTema } from "@/compartido/tema/useTema";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { Marca } from "@/compartido/ui/Marca";
import { debeActualizar } from "./version";

/** Arranque: pide la configuración y decide a dónde va (actualizar, bienvenida o liga). */
export function PantallaArranque({ apiUrl, versionInstalada }: { apiUrl: string; versionInstalada: string }) {
  const router = useRouter();
  const { color } = useTema();
  const config = useQuery({ queryKey: ["app", "config"], queryFn: ({ signal }) => pedirConfigApp(apiUrl, signal), staleTime: 0, retry: 1 });
  const sesion = useSesion();
  const [bienvenidaVista] = usePreferencia<"si" | "no">("bienvenida.vista", "no", ["si", "no"]);

  useEffect(() => {
    if (!config.isFetchedAfterMount || sesion.estado === "cargando") return;
    const obsoleta = config.data && debeActualizar(versionInstalada, config.data.version_minima);
    SplashScreen.hideAsync();
    if (obsoleta) router.replace("/actualizar");
    else if (sesion.estado === "fuera" && bienvenidaVista === "no") router.replace("/bienvenida");
    else router.replace("/liga");
  }, [config.isFetchedAfterMount, config.data, router, versionInstalada, sesion.estado, bienvenidaVista]);

  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <Marca alto={28} />
      <ActivityIndicator color={color.muted} />
    </View>
  );
}

const styles = StyleSheet.create({
  caja: { flex: 1, alignItems: "center", justifyContent: "center", gap: 20 },
});
