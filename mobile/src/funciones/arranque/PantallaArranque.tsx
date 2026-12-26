import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useIsFocused, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useIsRestoring, useQuery } from "@tanstack/react-query";
import { pedirConfigApp } from "@/compartido/red/configApp";
import { useEnLinea } from "@/compartido/red/RedProvider";
import { useTema } from "@/compartido/tema/useTema";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { Marca } from "@/compartido/ui/Marca";
import { destinoArranque } from "./version";

/** Arranque: pide la configuración y decide a dónde va (actualizar, bienvenida o liga). */
export function PantallaArranque({ apiUrl, versionInstalada }: { apiUrl: string; versionInstalada: string }) {
  const router = useRouter();
  const { color } = useTema();
  const config = useQuery({ queryKey: ["app", "config"], queryFn: ({ signal }) => pedirConfigApp(apiUrl, signal), staleTime: 0, retry: 1 });
  const sesion = useSesion();
  const enLinea = useEnLinea();
  const [bienvenidaVista] = usePreferencia<"si" | "no">("bienvenida.vista", "no", ["si", "no"]);
  const restaurando = useIsRestoring();
  const enfocada = useIsFocused();

  useEffect(() => {
    if (!enfocada) SplashScreen.hideAsync();
  }, [enfocada]);

  useEffect(() => {
    const destino = destinoArranque({
      instalada: versionInstalada,
      minima: config.data?.version_minima ?? null,
      sesion: sesion.estado,
      bienvenida: bienvenidaVista,
      configLista: config.isFetchedAfterMount,
      enLinea,
      restaurando,
    });
    if (destino === "esperar") return;
    SplashScreen.hideAsync();
    // La versión mínima manda también bajo una ruta profunda: se sustituye la pila entera.
    if (destino === "actualizar") {
      router.dismissAll();
      router.replace("/actualizar");
      return;
    }
    if (!enfocada) return;
    if (destino === "bienvenida") router.replace("/bienvenida");
    else router.replace("/liga");
  }, [enfocada, config.isFetchedAfterMount, config.data, router, versionInstalada, sesion.estado, bienvenidaVista, enLinea, restaurando]);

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
