import { Platform } from "react-native";
import type { ReactNode } from "react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Proveedores } from "@/compartido/Proveedores";
import { GestorAvisos } from "@/compartido/avisos/GestorAvisos";
import { GestorSegundoPlano } from "@/segundo-plano/GestorSegundoPlano";
import "@/segundo-plano/tarea";
import { instalarNotificaciones } from "@/compartido/avisos/puerto";
import { notificaciones } from "@/infra/notificaciones";
import { BandaSinRed } from "@/compartido/ui/BandaSinRed";
import { useTema } from "@/compartido/tema/useTema";
import { PantallaError } from "@/funciones/errores";
import { almacen } from "@/infra/almacen";
import { entorno } from "@/infra/entorno";
import { red } from "@/infra/red";
import { sesiones } from "@/infra/sesion";

// La primera ruta es la de arranque (index), no las pestañas: así siempre se pide la configuración.
export const unstable_settings = { initialRouteName: "index" };

// Hojas de las maquetas: asa visible; en iOS la cabecera es la nativa de la hoja, en Android la dibuja la página
// y la hoja lleva las esquinas de 28 de Material.
const HOJA = {
  presentation: "formSheet" as const,
  sheetGrabberVisible: true,
  sheetCornerRadius: Platform.OS === "android" ? 28 : undefined,
  headerShown: Platform.OS === "ios",
};

// La pantalla de inicio nativa se queda hasta que la pantalla 1 decide a dónde va (ver index.tsx).
SplashScreen.preventAutoHideAsync();

// Aquí, y solo aquí, se eligen los adaptadores: el resto de la app recibe puertos.
instalarNotificaciones(notificaciones);

export default function RaizLayout() {
  return (
    <Proveedores
      almacen={almacen}
      red={red}
      sesiones={sesiones}
      versionApp={entorno.versionApp}
      apiUrl={entorno.apiUrl}
      alFallar={(reintentar) => <PantallaError onReintentar={reintentar} />}
    >
      <Contenido />
    </Proveedores>
  );
}

function Contenido(): ReactNode {
  const { color } = useTema();
  useEffect(() => {
    // Respaldo: si nadie ha ocultado la pantalla de inicio tras 5 segundos, se oculta.
    const t = setTimeout(() => SplashScreen.hideAsync(), 5000);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      <BandaSinRed />
      <GestorAvisos />
      <GestorSegundoPlano />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Screen name="ficha/empresa" options={{ ...HOJA, sheetAllowedDetents: [0.6, 0.95] }} />
        <Stack.Screen name="avisos" options={{ ...HOJA, sheetAllowedDetents: [0.6, 0.95] }} />
        {/* El detalle de un aviso se abre en hoja sobre la lista, como en la maqueta. */}
        <Stack.Screen name="avisos/[id]" options={{ ...HOJA, sheetAllowedDetents: [0.6, 0.95] }} />
        {/* Unirse y crear: hojas compactas, solo el campo y su nota (maqueta). */}
        <Stack.Screen name="privadas-hojas/unirme" options={{ ...HOJA, sheetAllowedDetents: [0.34] }} />
        <Stack.Screen name="privadas-hojas/crear-liga" options={{ ...HOJA, sheetAllowedDetents: [0.34] }} />
        <Stack.Screen name="privadas-hojas/miembros" options={{ ...HOJA, sheetAllowedDetents: [0.5, 0.9] }} />
        <Stack.Screen name="privadas-hojas/como-compara" options={{ ...HOJA, sheetAllowedDetents: [0.5, 0.9] }} />
        <Stack.Screen name="(acceso)/avisos-alta" options={{ ...HOJA, sheetAllowedDetents: [0.5, 0.9] }} />
        <Stack.Screen name="ventana/[id]" />
        <Stack.Screen name="editar/[id]" />
      </Stack>
    </>
  );
}
