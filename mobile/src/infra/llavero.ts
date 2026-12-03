import * as SecureStore from "expo-secure-store";
import type { Llavero } from "@/compartido/plataforma/puertos";

// El llavero del sistema limita cada valor a unos 2 KB y una sesión de Supabase lo supera,
// así que el valor se parte en trozos y se guarda con un índice.
const TROZO = 1800;
const claveTrozo = (clave: string, n: number) => `${clave}.${n}`;
const claveCuenta = (clave: string) => `${clave}.n`;

export const llavero: Llavero = {
  async leer(clave) {
    const cuenta = await SecureStore.getItemAsync(claveCuenta(clave));
    if (cuenta === null) return null;
    const trozos = await Promise.all(
      Array.from({ length: Number(cuenta) }, (_, n) => SecureStore.getItemAsync(claveTrozo(clave, n))),
    );
    return trozos.some((t) => t === null) ? null : trozos.join("");
  },
  async escribir(clave, valor) {
    await this.borrar(clave);
    const trozos = valor.match(new RegExp(`.{1,${TROZO}}`, "gs")) ?? [""];
    await Promise.all(trozos.map((t, n) => SecureStore.setItemAsync(claveTrozo(clave, n), t)));
    await SecureStore.setItemAsync(claveCuenta(clave), String(trozos.length));
  },
  async borrar(clave) {
    const cuenta = await SecureStore.getItemAsync(claveCuenta(clave));
    if (cuenta === null) return;
    await Promise.all(Array.from({ length: Number(cuenta) }, (_, n) => SecureStore.deleteItemAsync(claveTrozo(clave, n))));
    await SecureStore.deleteItemAsync(claveCuenta(clave));
  },
};
