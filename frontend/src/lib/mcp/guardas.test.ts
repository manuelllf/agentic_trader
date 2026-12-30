import { describe, expect, it } from "vitest";
import { sinCanceladas } from "./guardas";

const ping = (id: unknown) => ({ jsonrpc: "2.0", id, method: "ping" });
const cancela = (requestId: unknown) => ({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId } });
const lote = (mensajes: unknown[]) => JSON.stringify(mensajes);
const quedan = (cuerpo: string) => {
  const limpio = sinCanceladas(cuerpo);
  return limpio === null ? null : (JSON.parse(limpio) as unknown[]);
};

describe("sinCanceladas", () => {
  it("deja igual lo que no es un lote o no se puede leer", () => {
    const solo = JSON.stringify(ping(1));
    expect(sinCanceladas(solo)).toBe(solo);
    expect(sinCanceladas("[no-json")).toBe("[no-json");
    const sinCancelar = lote([ping(1), ping(2)]);
    expect(sinCanceladas(sinCancelar)).toBe(sinCancelar);
    expect(sinCanceladas("  " + sinCancelar + "  ")).toBe("  " + sinCancelar + "  ");
  });

  it("quita la petición cancelada y su aviso, y deja el resto", () => {
    expect(quedan(lote([ping(8), cancela(8), ping(9)]))).toEqual([ping(9)]);
    expect(quedan(lote([cancela(8), ping(8)]))).toBeNull();
    expect(quedan(lote([cancela(8)]))).toBeNull();
  });

  it("conserva las notificaciones legítimas y las respuestas", () => {
    const inicializada = { jsonrpc: "2.0", method: "notifications/initialized" };
    expect(quedan(lote([ping(9), inicializada, cancela(8)]))).toEqual([ping(9), inicializada]);
    const respuesta = { jsonrpc: "2.0", id: 8, result: {} };
    expect(quedan(lote([respuesta, cancela(8)]))).toEqual([respuesta]);
  });

  it("distingue el id 1 del id de texto", () => {
    expect(quedan(lote([ping(1), cancela("1")]))).toEqual([ping(1)]);
    expect(quedan(lote([ping("1"), cancela(1)]))).toEqual([ping("1")]);
    expect(quedan(lote([ping("1"), cancela("1")]))).toBeNull();
  });

  it("una cancelación sin requestId no borra ninguna petición", () => {
    const sinParams = { jsonrpc: "2.0", method: "notifications/cancelled" };
    expect(quedan(lote([ping(9), sinParams]))).toEqual([ping(9)]);
  });
});
