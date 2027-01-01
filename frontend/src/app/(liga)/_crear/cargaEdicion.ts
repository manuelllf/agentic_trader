import {
  getCatalogoAmpliado, getFicha, getMercadoAmpliado, getPantallaEditar, miVentana, previsualizarSeleccion, verEstrategia,
  type Catalogo, type Estrategia, type PantallaEditar, type PreviewSeleccion, type Receta, type RecetaEntrada, type Ventana,
} from "@/lib/liga/api";
import { fijar, invalidar, leerFresco, obtener, precargar } from "@/lib/liga/cache";
import { estadoDeEdicion, recetaDe, type EstadoEstudio } from "./estado";

export type Edicion = { catalogo: Catalogo; edicion: { id: string; estado: EstadoEstudio } };
type Datos = { estrategia: Estrategia; receta: Receta | null; ventana: Ventana[] | null; preview: PreviewSeleccion | null };

// Guardar reescribe la receta entera: con una copia vieja se perdería lo cambiado en otro dispositivo.
const FRESCURA_EDICION = 15_000;

/** Cuerpo de la vista previa del estudio; también es su clave. */
export function clavePreviaEstudio(receta: RecetaEntrada): string {
  return JSON.stringify({ ...receta, idea: null, muro: true });
}

function componer(id: string, catalogo: Catalogo, d: Datos): Edicion {
  return { catalogo, edicion: { id, estado: estadoDeEdicion(catalogo, d.estrategia, d.receta) } };
}

function parte<T extends object>(valor: T | { error: true } | null): T | null {
  return valor && !("error" in valor) ? valor : null;
}

/** Todo el editor en una petición. Con un servidor que aún no la tiene, las dos de siempre. */
async function pedirDatos(id: string, senal: AbortSignal): Promise<Datos | string> {
  const r: PantallaEditar | string = await getPantallaEditar(id, leerFresco("ventana") !== undefined, senal);
  if (typeof r !== "string") {
    fijar(`estrategia:${id}`, r.estrategia);
    return { estrategia: r.estrategia, receta: r.receta, ventana: parte(r.ventana), preview: parte(r.preview) };
  }
  const [estrategia, ficha] = await Promise.all([verEstrategia(id), getFicha(id, senal)]);
  if (typeof estrategia === "string") return estrategia;
  if (typeof ficha === "string") return ficha;
  return { estrategia, receta: ficha.receta, ventana: null, preview: null };
}

function datosDe(id: string): Promise<Datos | string> {
  return obtener<Datos | string>(`edicion:${id}`, (senal) => pedirDatos(id, senal), FRESCURA_EDICION);
}

/** La ventana que ya viaja con el editor; si no vino, la suya. */
export async function ventanaConEdicion(id: string): Promise<Ventana[] | string> {
  const d = await datosDe(id);
  return (typeof d !== "string" && d.ventana) || miVentana();
}

/** Lo ya cargado de una estrategia, para abrir el editor sin pantalla de espera. */
export function edicionEnCache(id: string): Edicion | null {
  const catalogo = leerFresco<Catalogo | string>("catalogo-ampliado");
  const d = leerFresco<Datos | string>(`edicion:${id}`, FRESCURA_EDICION);
  if (!catalogo || !d || typeof catalogo === "string" || typeof d === "string") return null;
  return componer(id, catalogo, d);
}

/** Carga lo necesario para editar; si falla devuelve el mensaje y no deja el error guardado. */
export async function cargarEdicion(id: string): Promise<Edicion | string> {
  const [catalogo, d] = await Promise.all([
    obtener<Catalogo | string>("catalogo-ampliado", getCatalogoAmpliado), datosDe(id),
  ]);
  if (typeof catalogo === "string") { invalidar("catalogo-ampliado"); return catalogo; }
  if (typeof d === "string") { invalidar(`edicion:${id}`); return d; }
  const r = componer(id, catalogo, d);
  const clave = `preview-estudio:${clavePreviaEstudio(recetaDe(r.edicion.estado))}`;
  if (d.preview && leerFresco(clave) === undefined) fijar(clave, d.preview);
  return r;
}

/** Adelanta el editor cuando se ve la intención de abrirlo (menú o botón), también su vista previa. */
export function prepararEdicion(id: string): void {
  precargar("ventana", () => ventanaConEdicion(id));
  precargar("mercado-ampliado", getMercadoAmpliado);
  void cargarEdicion(id).then((r) => {
    if (typeof r === "string") return;
    const clave = clavePreviaEstudio(recetaDe(r.edicion.estado));
    precargar<PreviewSeleccion | string>(`preview-estudio:${clave}`,
      (senal) => previsualizarSeleccion(JSON.parse(clave), senal));
  }).catch(() => {});
}
