import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import type { Red } from "@/compartido/plataforma/puertos";

// `isInternetReachable` es null mientras el sistema comprueba: ahí se da por buena la conexión.
const hayRed = (e: NetInfoState) => e.isConnected !== false && e.isInternetReachable !== false;

export const red: Red = {
  enLinea: async () => hayRed(await NetInfo.fetch()),
  suscribir: (avisar) => NetInfo.addEventListener((e) => avisar(hayRed(e))),
};
