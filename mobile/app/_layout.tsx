import "@/compartido/ui/polyfillIntl";
import { Platform } from "react-native";
import type { ReactNode } from "react";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import {
  DarkTheme, DefaultTheme, Stack, ThemeProvider, useGlobalSearchParams, usePathname, useRouter,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Proveedores } from "@/compartido/Proveedores";
import { GestorAvisos } from "@/compartido/avisos/GestorAvisos";
import { GestorSegundoPlano } from "@/segundo-plano/GestorSegundoPlano";
import "@/segundo-plano/tarea";
import { instalarNotificaciones } from "@/compartido/avisos/puerto";
import { notificaciones } from "@/infra/notificaciones";
import { BandaSinRed } from "@/compartido/ui/BandaSinRed";
import { useQuery } from "@tanstack/react-query";
import { useYo } from "@/compartido/liga/datos";
import {
  conQuery, debeCompletarCuenta, debeIrADosPasos, guardarDestinoAal2, rutaExentaDeDosPasos,
} from "@/compartido/liga/completar";
import { registrarAlFaltaAal2 } from "@/compartido/api/Api";
import { useSesion, useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { PantallaError } from "@/funciones/errores";
import { almacen } from "@/infra/almacen";
import { entorno } from "@/infra/entorno";
import { red } from "@/infra/red";
import { fijarUrlApi, sesiones } from "@/infra/sesion";

// La primera ruta es la de arranque (index), no las pestañas: así siempre se pide la configuración.
export const unstable_settings = { initialRouteName: "index" };

const VIDRIO = Platform.OS === "ios" && isLiquidGlassAvailable();

// Hojas de las maquetas: asa visible; en iOS 26+ el fondo es transparente para no tapar el cristal del sistema.
const HOJA = {
  presentation: "formSheet" as const,
  sheetGrabberVisible: true,
  sheetCornerRadius: Platform.OS === "android" ? 28 : undefined,
  headerShown: Platform.OS === "ios",
  ...(VIDRIO ? { contentStyle: { backgroundColor: "transparent" } } : {}),
};

// La pantalla de inicio nativa se queda hasta que la pantalla 1 decide a dónde va (ver index.tsx).
SplashScreen.preventAutoHideAsync();

// Aquí, y solo aquí, se eligen los adaptadores: el resto de la app recibe puertos.
instalarNotificaciones(notificaciones);
fijarUrlApi(entorno.apiUrl);

export default function RaizLayout() {
  return (
    <Proveedores
      almacen={almacen}
      red={red}
      sesiones={sesiones}
      versionApp={entorno.versionApp}
      apiUrl={entorno.apiUrl}
      webUrl={entorno.webUrl}
      alFallar={(reintentar) => <PantallaError onReintentar={reintentar} />}
    >
      <Contenido />
    </Proveedores>
  );
}

function Contenido(): ReactNode {
  const { color, esquema } = useTema();
  const router = useRouter();
  const ruta = usePathname();
  const parametros = useGlobalSearchParams();
  const sesion = useSesion();
  const sesiones = useSesiones();
  const yo = useYo(sesion.estado === "dentro");
  const niveles = useQuery({
    queryKey: ["sesion", "niveles"],
    queryFn: () => sesiones.niveles(),
    enabled: sesion.estado === "dentro",
    staleTime: 0,
  });
  // Como la web: si la cuenta está pendiente, se pasa por completar salvo en las rutas exentas.
  // Y quien debe el segundo factor va a dos-pasos estés donde estés; sin dato no se redirige,
  // para no entrar en bucle si la lectura falla ni pisar a quien justo lo acaba de pasar.
  useEffect(() => {
    if (sesion.estado !== "dentro" || niveles.isFetching) return;
    const nivel = niveles.data;
    if (nivel && debeIrADosPasos(nivel.actual, nivel.siguiente, ruta)) {
      guardarDestinoAal2(conQuery(ruta, parametros));
      router.dismissAll();
      router.replace("/(acceso)/dos-pasos");
      return;
    }
    if (yo.data && debeCompletarCuenta(yo.data.pendiente === true, ruta)) {
      router.replace("/(acceso)/completar");
    }
  }, [sesion.estado, niveles.data, niveles.isFetching, yo.data, ruta, parametros, router]);
  // E4: si la lectura de niveles falla y el servidor deniega con falta_aal2, la misma
  // salida a dos-pasos (exenta en las pantallas de acceso, sin bucle).
  useEffect(() => registrarAlFaltaAal2(() => {
    if (rutaExentaDeDosPasos(ruta)) return;
    guardarDestinoAal2(conQuery(ruta, parametros));
    router.dismissAll();
    router.replace("/(acceso)/dos-pasos");
  }), [ruta, parametros, router]);
  // Sin esto la navegación va siempre en claro y el cristal de las barras sale gris sobre negro.
  const base = esquema === "oscuro" ? DarkTheme : DefaultTheme;
  const tema = { ...base, colors: { ...base.colors, primary: color.accent, background: color.bg, text: color.ink } };
  useEffect(() => {
    // Respaldo: si nadie ha ocultado la pantalla de inicio tras 5 segundos, se oculta.
    const t = setTimeout(() => SplashScreen.hideAsync(), 5000);
    return () => clearTimeout(t);
  }, []);
  return (
    <ThemeProvider value={tema}>
      <BandaSinRed />
      <GestorAvisos />
      <GestorSegundoPlano />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Screen name="ficha/empresa" options={{ ...HOJA, sheetAllowedDetents: [0.6, 0.95] }} />
        <Stack.Screen name="avisos" options={{ ...HOJA, sheetAllowedDetents: [0.6, 0.95] }} />
        {/* El detalle de un aviso se abre en hoja sobre la lista, como en la maqueta. */}
        <Stack.Screen name="avisos/[id]" options={{ ...HOJA, sheetAllowedDetents: [0.6, 0.95] }} />
        {/* Unirse y crear: paso de código/nombre y paso de elegir estrategia (maqueta v3). */}
        <Stack.Screen name="privadas-hojas/unirme" options={{ ...HOJA, sheetAllowedDetents: [0.55, 0.85] }} />
        <Stack.Screen name="privadas-hojas/crear-liga" options={{ ...HOJA, sheetAllowedDetents: [0.55, 0.85] }} />
        <Stack.Screen name="privadas-hojas/miembros" options={{ ...HOJA, sheetAllowedDetents: [0.5, 0.9] }} />
        <Stack.Screen name="privadas-hojas/como-compara" options={{ ...HOJA, sheetAllowedDetents: [0.5, 0.9] }} />
        <Stack.Screen name="(acceso)/avisos-alta" options={{ ...HOJA, sheetAllowedDetents: [0.5, 0.9] }} />
        <Stack.Screen name="ventana/[id]" />
        <Stack.Screen name="editar/[id]" />
        {/* Sin gesto de volver: cerrar guarda la estrategia en Listas y el gesto se lo saltaría. */}
        <Stack.Screen name="estudio" options={{ gestureEnabled: false }} />
      </Stack>
    </ThemeProvider>
  );
}
