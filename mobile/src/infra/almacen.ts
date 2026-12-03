import Almacenamiento from "expo-sqlite/kv-store";
import type { Almacen } from "@/compartido/plataforma/puertos";

// Funciona también en Expo Go. Si más adelante se prefiere MMKV, solo cambia este archivo.
export const almacen: Almacen = {
  leer: (clave) => Almacenamiento.getItemSync(clave),
  escribir: (clave, valor) => Almacenamiento.setItemSync(clave, valor),
  borrar: (clave) => Almacenamiento.removeItemSync(clave),
};
