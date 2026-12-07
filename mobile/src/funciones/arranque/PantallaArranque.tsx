import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useQuery } from "@tanstack/react-query";
import { pedirConfigApp } from "@/compartido/red/configApp";
import { useTema } from "@/compartido/tema/useTema";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { debeActualizar } from "./version";

/** Pantalla 1. Pide la configuración y decide a dónde va: la app, o «actualizar» si es muy antigua. */
export function PantallaArranque({ apiUrl, versionInstalada }: { apiUrl: string; versionInstalada: string }) {
  const router = useRouter();
  const { color } = useTema();
  // Siempre se pide de nuevo: un dato guardado de otra sesión no decide si la versión sirve.
  const config = useQuery({ queryKey: ["app", "config"], queryFn: ({ signal }) => pedirConfigApp(apiUrl, signal), staleTime: 0, retry: 1 });
  const sesion = useSesion();
  // La bienvenida se enseña una vez, a quien no tiene sesión. Al salir de ella queda marcada como vista.
  const [bienvenidaVista] = usePreferencia<"si" | "no">("bienvenida.vista", "no", ["si", "no"]);

  useEffect(() => {
    // Se espera a una respuesta de esta sesión (aunque sea un error). Sin red se entra igual.
    if (!config.isFetchedAfterMount || sesion.estado === "cargando") return;
    const obsoleta = config.data && debeActualizar(versionInstalada, config.data.version_minima);
    SplashScreen.hideAsync();
    if (obsoleta) router.replace("/actualizar");
    else if (sesion.estado === "fuera" && bienvenidaVista === "no") router.replace("/bienvenida");
    else router.replace("/liga");
  }, [config.isFetchedAfterMount, config.data, router, versionInstalada, sesion.estado, bienvenidaVista]);

  return (
    <View style={[styles.caja, { backgroundColor: color.bg }]}>
      <ActivityIndicator color={color.muted} />
    </View>
  );
}

const styles = StyleSheet.create({ caja: { flex: 1, alignItems: "center", justifyContent: "center" } });
