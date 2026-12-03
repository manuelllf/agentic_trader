import type { ReactNode } from "react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Proveedores } from "@/compartido/Proveedores";
import { BandaSinRed } from "@/compartido/ui/BandaSinRed";
import { useTema } from "@/compartido/tema/useTema";
import { PantallaError } from "@/funciones/errores";
import { almacen } from "@/infra/almacen";
import { entorno } from "@/infra/entorno";
import { red } from "@/infra/red";
import { sesiones } from "@/infra/sesion";

// La primera ruta es la de arranque (index), no las pestañas: así siempre se pide la configuración.
export const unstable_settings = { initialRouteName: "index" };

// La pantalla de inicio nativa se queda hasta que la pantalla 1 decide a dónde va (ver index.tsx).
SplashScreen.preventAutoHideAsync();

// Aquí, y solo aquí, se eligen los adaptadores: el resto de la app recibe puertos.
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
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Screen name="ficha/empresa" options={{ presentation: "formSheet", sheetAllowedDetents: [0.5, 0.9], headerShown: false }} />
      </Stack>
    </>
  );
}
