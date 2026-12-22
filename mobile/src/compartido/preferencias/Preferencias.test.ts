import { describe, expect, it } from "vitest";
import { crearTiendaPreferencias } from "./Preferencias";

function almacenFalso(inicial: Record<string, string> = {}) {
  const datos = { ...inicial };
  return {
    datos,
    leer: (clave: string) => datos[clave] ?? null,
    escribir: (clave: string, valor: string) => {
      datos[clave] = valor;
    },
    borrar: (clave: string) => {
      delete datos[clave];
    },
  };
}

describe("crearTiendaPreferencias", () => {
  it("una pantalla ve al momento lo que guarda otra pantalla con la misma clave", () => {
    const tienda = crearTiendaPreferencias(almacenFalso());
    const vistas: string[] = [];
    tienda.suscribir("avisos.dispositivo", () => {
      vistas.push(tienda.leer("avisos.dispositivo", "apagado", ["activo", "apagado"]));
    });
    tienda.guardar("avisos.dispositivo", "activo");
    expect(vistas).toEqual(["activo"]);
    expect(tienda.leer("avisos.dispositivo", "apagado", ["activo", "apagado"])).toBe("activo");
  });

  it("lee el valor guardado y usa el defecto si no vale", () => {
    const tienda = crearTiendaPreferencias(almacenFalso({ "prefs.avisos.dispositivo": "activo" }));
    expect(tienda.leer("avisos.dispositivo", "apagado", ["activo", "apagado"])).toBe("activo");
    const otra = crearTiendaPreferencias(almacenFalso({ "prefs.avisos.dispositivo": "raro" }));
    expect(otra.leer("avisos.dispositivo", "apagado", ["activo", "apagado"])).toBe("apagado");
  });
});
