import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { Notificaciones, PermisoAvisos } from "@/compartido/plataforma/puertos";

// Cómo se muestra un aviso con la app abierta: banner y sonido, sin tocar la insignia.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

function traducir(estado: string): PermisoAvisos {
  if (estado === "granted") return "concedido";
  if (estado === "denied") return "denegado";
  return "pendiente";
}

/** Adaptador del puerto de avisos con expo-notifications. El token necesita el id del proyecto de Expo. */
export const notificaciones: Notificaciones = {
  permiso: async () => traducir((await Notifications.getPermissionsAsync()).status),
  pedirPermiso: async () => traducir((await Notifications.requestPermissionsAsync()).status),
  tokenEnvio: async () => {
    if (!Device.isDevice) return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null;
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  },
  crearCanales: async (nombres) => {
    if (Platform.OS !== "android") return;
    // Importancia de Android: 4 alta (aviso con sonido), 3 normal.
    await Notifications.setNotificationChannelAsync("cartera", { name: nombres.cartera, importance: 4 });
    await Notifications.setNotificationChannelAsync("resultados", { name: nombres.resultados, importance: 3 });
    await Notifications.setNotificationChannelAsync("incidencias", { name: nombres.incidencias, importance: 3 });
  },
  ajustarInsignia: async (cuantas) => {
    await Notifications.setBadgeCountAsync(cuantas);
  },
  alTocar: (avisar) => {
    const suscripcion = Notifications.addNotificationResponseReceivedListener((respuesta) => {
      const ruta = respuesta.notification.request.content.data?.ruta;
      if (typeof ruta === "string") avisar(ruta);
    });
    return () => suscripcion.remove();
  },
};
