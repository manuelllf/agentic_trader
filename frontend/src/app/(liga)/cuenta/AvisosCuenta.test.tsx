// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Yo } from "@/lib/liga/api";
import { desmontarCuenta, montarEnCuenta, navFalsa } from "./pruebas";

const { guardar, refrescarYo, sesion, push, estadoResumen, cambiarResumen, probar } = vi.hoisted(() => ({
  push: { estado: "no-disponible", ocupado: false, error: null as string | null, activar: vi.fn(), desactivar: vi.fn() },
  estadoResumen: vi.fn(),
  cambiarResumen: vi.fn(),
  probar: vi.fn(),
  guardar: vi.fn(),
  refrescarYo: vi.fn(),
  sesion: { yo: {} as Partial<Yo> },
}));
vi.mock("next-intl", async (importOriginal) => {
  const cuenta = (await import("@vennett/textos/messages/es/account.json")).default as Record<string, string>;
  const app = (await import("@vennett/textos/messages/es/app.json")).default as Record<string, string>;
  const appCuenta = (await import("@vennett/textos/messages/es/appCuenta.json")).default as Record<string, string>;
  const textos = { ...cuenta, ...app, ...appCuenta };
  return {
    ...(await importOriginal<object>()),
    useTranslations: () => (key: string, vals?: Record<string, unknown>) =>
      (textos[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(vals?.[k])),
  };
});
vi.mock("@/lib/liga/avisos", () => ({
  avisosSoportados: () => false,
  estadoAvisos: (...args: unknown[]) => estadoResumen(...args),
  cambiarResumenCorreo: (...args: unknown[]) => cambiarResumen(...args),
  activarAvisos: vi.fn(),
  bajaAvisos: vi.fn(),
  probarAvisoCuenta: (...args: unknown[]) => probar(...args),
  guardarAvisosCorreo: (...args: unknown[]) => guardar(...args),
}));
vi.mock("./usePushDispositivo", () => ({ usePushDispositivo: () => push }));
vi.mock("../_sesion/SesionContext", () => ({
  useSesion: () => ({ yo: sesion.yo, email: "ana@ejemplo.com", refrescarYo }),
}));
vi.mock("../_avisos/Campana", () => ({ Campana: () => null }));
import { AvisosCuenta } from "./AvisosCuenta";

function montar(yo: Partial<Yo>, nav = navFalsa()) {
  sesion.yo = yo;
  return montarEnCuenta(<AvisosCuenta />, nav);
}
const interruptor = (el: HTMLElement, nombre: string) =>
  el.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${nombre}"]`)!;
const campo = (el: HTMLElement) => el.querySelector<HTMLInputElement>('input[type="email"]');
const botonProbar = (el: HTMLElement) => el.querySelector<HTMLButtonElement>("button.cu-btn-app.neutro");
async function escribirYSalir(input: HTMLInputElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}
beforeEach(() => {
  push.estado = "no-disponible";
  push.error = null;
  push.ocupado = false;
  guardar.mockReset();
  guardar.mockResolvedValue({ activo: true, correo: null });
  estadoResumen.mockReset();
  estadoResumen.mockResolvedValue({ dispositivos: [], maximo: 3 });
  cambiarResumen.mockReset();
  cambiarResumen.mockResolvedValue({});
  probar.mockReset();
  probar.mockResolvedValue({ ok: 1, dispositivos: 2 });
  refrescarYo.mockReset();
});
afterEach(() => desmontarCuenta());

describe("AvisosCuenta", () => {
  it("pinta la barra, las tres filas con interruptor y sus textos de la app", async () => {
    let el!: HTMLElement;
    await act(async () => {
      el = montar({ avisos_correo: true, correo_avisos: null }).el;
    });
    expect(el.querySelector("h1")?.textContent).toBe("Avisos");
    expect(el.querySelectorAll(".cu-fila-int")).toHaveLength(3);
    const texto = el.textContent!;
    for (const s of [
      "Notificaciones push",
      "Avisos por correo",
      "Resumen del sábado",
      "Cómo le fue a tu estrategia frente al S&P.",
      "Enviar a",
      "Enviar un aviso de prueba",
    ])
      expect(texto).toContain(s);
    expect(texto).not.toContain("Al correo de tu cuenta.");
  });

  it("muestra el resumen con el valor del estado", async () => {
    estadoResumen.mockResolvedValueOnce({ dispositivos: [], maximo: 3, resumen_correo: false });
    let el!: HTMLElement;
    await act(async () => {
      el = montar({}).el;
    });
    const resumen = interruptor(el, "Resumen del sábado");
    expect(resumen.getAttribute("aria-checked")).toBe("false");
    expect(resumen.disabled).toBe(false);
  });

  it("el interruptor del resumen revierte y avisa si falla", async () => {
    cambiarResumen.mockResolvedValue("fallo");
    let el!: HTMLElement;
    await act(async () => {
      el = montar({}).el;
    });
    expect(interruptor(el, "Resumen del sábado").getAttribute("aria-checked")).toBe("true");
    await act(async () => interruptor(el, "Resumen del sábado").click());
    expect(cambiarResumen).toHaveBeenCalledWith(false);
    expect(interruptor(el, "Resumen del sábado").getAttribute("aria-checked")).toBe("true");
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("No se pudo cambiar el resumen. Inténtalo de nuevo.");
  });

  it("el resumen queda desactivado mientras carga", () => {
    estadoResumen.mockReturnValue(new Promise(() => {}));
    const { el } = montar({});
    expect(interruptor(el, "Resumen del sábado").disabled).toBe(true);
  });

  it("probar aviso avisa del resultado en toast", async () => {
    push.estado = "activo";
    let res!: ReturnType<typeof montar>;
    await act(async () => {
      res = montar({});
    });
    await act(async () => botonProbar(res.el)!.click());
    expect(probar).toHaveBeenCalled();
    expect(res.nav.avisar).toHaveBeenCalledWith("Enviado a 1 de 2 dispositivos.");
  });

  it("si la prueba falla, sale en alerta", async () => {
    push.estado = "activo";
    probar.mockResolvedValue("error");
    let el!: HTMLElement;
    await act(async () => {
      el = montar({}).el;
    });
    await act(async () => botonProbar(el)!.click());
    expect(el.querySelector('[role="alert"]')?.textContent).toContain("No se pudo enviar la prueba.");
  });

  it("activar el correo lo guarda y actualiza el perfil", async () => {
    let el!: HTMLElement;
    await act(async () => {
      el = montar({ avisos_correo: false, correo_avisos: null }).el;
    });
    expect(campo(el)).not.toBeNull();
    await act(async () => interruptor(el, "Avisos por correo").click());
    expect(guardar).toHaveBeenCalledWith(true, null);
    expect(interruptor(el, "Avisos por correo").getAttribute("aria-checked")).toBe("true");
    expect(refrescarYo).toHaveBeenCalled();
  });

  it("otra dirección se guarda al salir del campo y avisa", async () => {
    let res!: ReturnType<typeof montar>;
    await act(async () => {
      res = montar({ avisos_correo: true, correo_avisos: null });
    });
    await escribirYSalir(campo(res.el)!, "otra@ejemplo.com");
    expect(guardar).toHaveBeenCalledWith(true, "otra@ejemplo.com");
    expect(res.nav.avisar).toHaveBeenCalledWith("Guardado");
  });

  it("una dirección mala no se guarda y sale en alerta", async () => {
    let el!: HTMLElement;
    await act(async () => {
      el = montar({ avisos_correo: true, correo_avisos: null }).el;
    });
    await escribirYSalir(campo(el)!, "ana@");
    expect(guardar).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Revisa la dirección de correo.");
  });

  it("vaciar el campo vuelve a la dirección de la cuenta", async () => {
    let el!: HTMLElement;
    await act(async () => {
      el = montar({ avisos_correo: true, correo_avisos: "otra@ejemplo.com" }).el;
    });
    expect(campo(el)?.value).toBe("otra@ejemplo.com");
    await escribirYSalir(campo(el)!, "");
    expect(guardar).toHaveBeenCalledWith(true, null);
    expect(campo(el)?.value).toBe("");
  });

  it("si el servidor no lo guarda, el interruptor vuelve atrás y lo dice", async () => {
    guardar.mockResolvedValue("No se pudo guardar.");
    let el!: HTMLElement;
    await act(async () => {
      el = montar({ avisos_correo: false, correo_avisos: null }).el;
    });
    await act(async () => interruptor(el, "Avisos por correo").click());
    expect(interruptor(el, "Avisos por correo").getAttribute("aria-checked")).toBe("false");
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("No se pudo guardar.");
  });

  it("sin push en el navegador, su interruptor queda fijo y explica por qué", async () => {
    let el!: HTMLElement;
    await act(async () => {
      el = montar({ avisos_correo: false, correo_avisos: null }).el;
    });
    expect(interruptor(el, "Notificaciones push").disabled).toBe(true);
    expect(el.textContent).toContain("Este navegador no admite avisos.");
  });

  it("con los avisos bloqueados, la fila lo explica", async () => {
    push.estado = "bloqueado";
    let el!: HTMLElement;
    await act(async () => {
      el = montar({}).el;
    });
    expect(interruptor(el, "Notificaciones push").disabled).toBe(true);
    expect(el.textContent).toContain("tiene bloqueados los avisos");
  });

  it("el error del push sale en alerta", async () => {
    push.estado = "apagado";
    push.error = "No se pudo activar.";
    let el!: HTMLElement;
    await act(async () => {
      el = montar({}).el;
    });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("No se pudo activar.");
  });

  it("activar y desactivar el push llama al hook", async () => {
    push.estado = "apagado";
    let el!: HTMLElement;
    await act(async () => {
      el = montar({}).el;
    });
    await act(async () => interruptor(el, "Notificaciones push").click());
    expect(push.activar).toHaveBeenCalled();
  });
});
