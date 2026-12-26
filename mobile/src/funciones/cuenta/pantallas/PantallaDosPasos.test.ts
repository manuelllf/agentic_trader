import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const codigo = readFileSync(join(process.cwd(), "src/funciones/cuenta/pantallas/PantallaDosPasos.tsx"), "utf8");

describe("copiar la clave de dos pasos", () => {
  it("copia al portapapeles con expo-clipboard y avisa, sin abrir la hoja de compartir", () => {
    expect(codigo).toContain("expo-clipboard");
    expect(codigo).toContain("setStringAsync");
    expect(codigo).toContain("account_clave_copiada");
    expect(codigo).not.toContain("Share.share");
  });
});

describe("PantallaDosPasos: métodos con nombre y quitar sin mentir", () => {
  it("el alta no arranca sola: sin método se enseña el estado apagado con su botón", () => {
    expect(codigo).toContain('paso: "off"');
    expect(codigo).toContain("account_verif_off_frase");
    expect(codigo).toContain("account_verif_activar");
    expect(codigo.indexOf("sesiones.inscribirTotp(defecto)")).toBeGreaterThan(codigo.indexOf("empezarAlta"));
  });

  it("inscribe con nombre visible por defecto (Móvil o Método N) y avisa si se repite", () => {
    expect(codigo).toContain("account_metodo_movil");
    expect(codigo).toContain("account_metodo_n");
    expect(codigo).toContain("sesiones.inscribirTotp(defecto)");
    expect(codigo).toContain("sesiones.inscribirTotp(nuevo)");
    expect(codigo).toContain("account_metodo_nombre_duplicado");
    expect(codigo).toContain("account_metodo_nombre");
  });

  it("si el alta nueva falla tras borrar la anterior al renombrar, no restaura el alta muerta: suelta el alta y relee el estado real", () => {
    const inicio = codigo.indexOf("const aplicarNombre");
    const fin = codigo.indexOf("// Quita y vuelve a leer la realidad");
    const bloque = codigo.slice(inicio, fin);
    expect(inicio).toBeGreaterThan(-1);
    expect(fin).toBeGreaterThan(inicio);
    expect(bloque).not.toContain("setAlta(anterior)");
    expect(bloque).toContain("setAlta(null)");
    expect(bloque).toContain("recargar()");
  });

  it("lista los métodos con su fecha y solo deja quitar por fila si hay más de uno", () => {
    expect(codigo).toContain("etiquetaMetodo(metodo, i, t)");
    expect(codigo).toContain("fechaMetodo(metodo, t, idioma)");
    expect(codigo).toContain("actual.metodos.length > 1");
    expect(codigo).toContain("account_anadir_respaldo");
  });

  it("quitar usa hoja de confirmación, refresca la sesión y relee el estado real", () => {
    expect(codigo).toContain("HojaAcciones");
    expect(codigo).toContain("account_quitar_metodo_titulo");
    expect(codigo).toContain("account_quitar_verificacion");
    expect(codigo).toContain("sesiones.desinscribirTotp(m.id)");
    expect(codigo).toContain("sesiones.refrescar()");
    expect(codigo).toContain("invalidateQueries");
    expect(codigo).toContain("account_metodo_quitado");
    expect(codigo).toContain("account_verificacion_quitada");
    expect(codigo).toContain("system_operation_failed");
  });
});

describe("PantallaDosPasos: un fallo al leer los métodos se enseña como error, sin el estado viejo", () => {
  it("con la consulta en error se enseña el error con reintento y se oculta el estado anterior", () => {
    expect(codigo).toContain("estado.isError");
    expect(codigo).toContain("account_reintentar");
    expect(codigo).toContain("estado.refetch()");
    expect(codigo).toContain("const actual = estado.isError ? undefined : estado.data;");
  });

  it("tras quitar se quita la caché de métodos antes de releer, para no enseñar el estado viejo", () => {
    expect(codigo).toContain("removeQueries");
    expect(codigo).toContain('queryKey: ["cuenta", "dos-pasos"]');
  });

  it("el botón Quitar de cada fila lleva el nombre del método en su etiqueta accesible", () => {
    expect(codigo).toContain("accessibilityLabel={t(\"account_quitar_metodo_etiqueta\"");
  });
});
