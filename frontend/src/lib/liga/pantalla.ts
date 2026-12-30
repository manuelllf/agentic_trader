import { clavePreviewHoy, fijar, obtener, precargar, registrarSiembraPendiente } from "./cache";
import { getFicha, llamar, previsualizarSeleccion } from "./api";
import { precargarFicha } from "./ficha";

// Una petición por pantalla: el servidor devuelve sus modelos (PantallaLiga, PantallaMias…)
// y aquí cada campo se siembra en la clave de caché que consume su pantalla. Una parte con
// error (ParteError) no se siembra. Si el servidor es viejo (404) no se siembra nada y cada
// pantalla sigue con sus llamadas de siempre.
type PantallaLanzada = { pantalla: string; promesa: Promise<unknown> };

declare global {
  interface Window {
    __vennettPantalla?: PantallaLanzada;
    __vennettPrecargas?: Record<string, Promise<unknown>>;
  }
}

let resolverSiembra: (() => void) | null = null;
let promesaSiembra: Promise<void> | null = null;

/** Las pantallas esperan esta promesa antes de pedir: la siembra llega primero y no duplican. */
function asegurarPromesaSiembra(): void {
  if (promesaSiembra) return;
  promesaSiembra = new Promise<void>((resolver) => { resolverSiembra = resolver; });
  registrarSiembraPendiente(promesaSiembra);
}

function completarSiembra(): void {
  resolverSiembra?.();
  resolverSiembra = null;
}

const sembradas = new Set<string>();

function segmentoDeRuta(): string | null {
  const p = window.location.pathname.replace(/\/+$/, "") || "/";
  if (/^\/(en\/)?liga$/.test(p)) return "liga";
  if (/^\/(en\/)?mias$/.test(p)) {
    return new URLSearchParams(window.location.search).get("vista") === "seguimiento" ? "seguimiento" : "mias";
  }
  const priv = p.match(/^\/(?:en\/)?(privadas(?:\/[^/]+)?)$/);
  if (priv) return priv[1]!;
  if (/^\/(en\/)?cuenta(\/.*)?$/.test(p)) return "cuenta";
  const ficha = p.match(/^\/(?:en\/)?(ficha\/[^/]+)$/);
  if (ficha) return ficha[1]!;
  return null;
}

type Objeto = Record<string, unknown>;

function esParteError(valor: unknown): boolean {
  return !!valor && typeof valor === "object" && (valor as Objeto).error === true;
}

function sembrar(clave: string, valor: unknown): void {
  if (valor !== null && valor !== undefined && !esParteError(valor)) fijar(clave, valor);
}

function comoObjeto(valor: unknown): Objeto | null {
  return valor && typeof valor === "object" && !Array.isArray(valor) && !esParteError(valor)
    ? valor as Objeto : null;
}

/** Precarga la previa de una apuntada en cuanto su ficha llega, para que el detalle la encuentre. */
function precargarPrevia(id: string): void {
  void obtener(`ficha:${id}`, (senal) => getFicha(id, senal), 120_000)
    .then((ficha) => {
      const rec = comoObjeto(comoObjeto(ficha)?.receta);
      if (!rec || rec.id === null || rec.id === undefined) return;
      const clave = clavePreviewHoy(id, rec.id as string | number);
      // La previa del arranque puede registrarse después de sembrar (corre en un worker):
      // se mira también ahora, cuando la ficha ya está, para no repetir su petición.
      const delArranque = window.__vennettPrecargas?.[`preview:${id}`];
      if (delArranque) {
        precargar(clave, () => delArranque);
        return;
      }
      precargar(clave, (senal) =>
        previsualizarSeleccion({
          idea: rec.idea as string,
          reglas: rec.reglas as Parameters<typeof previsualizarSeleccion>[0]["reglas"],
          excluidas: (rec.excluidas as string[] | undefined) ?? [],
          pregunta: rec.pregunta as string,
          pesos: rec.pesos as Parameters<typeof previsualizarSeleccion>[0]["pesos"],
          n_empresas: rec.n_empresas as number,
          reparto: rec.reparto as string,
          max_por_sector: rec.max_por_sector as number,
        }, senal, { soloElegidas: true }));
    })
    .catch(() => {});
}

/** Al sembrar Mías, las fichas de la primera en juego y la primera apuntada salen en la misma oleada. */
function precargarPrimerasFichas(estrategias: unknown): void {
  if (!Array.isArray(estrategias)) return;
  const primera = (estado: string) => estrategias.find((e) => {
    const el = comoObjeto(e);
    return el && el.estado === estado && typeof el.id === "string";
  });
  for (const estado of ["jugando", "apuntada"]) {
    const el = comoObjeto(primera(estado));
    if (!el) continue;
    const id = el.id as string;
    const delArranque = window.__vennettPrecargas?.[id];
    if (delArranque) {
      precargar(`ficha:${id}`, () => delArranque);
      if (estado === "apuntada") precargarPrevia(id);
      continue;
    }
    precargarFicha(id, {
      id,
      nombre: typeof el.nombre === "string" ? el.nombre : id,
      escudo: el.escudo as never,
      esDueno: true,
    });
    if (estado === "apuntada") precargarPrevia(id);
  }
}

/** Al sembrar Liga, las tres primeras fichas de la tabla salen en la misma oleada que la sesión. */
function precargarVecinasLiga(clasificacion: Objeto): void {
  const filas = Array.isArray(clasificacion.filas) ? clasificacion.filas : [];
  let lanzadas = 0;
  for (const fila of filas) {
    if (lanzadas >= 3) break;
    const eq = comoObjeto(comoObjeto(fila)?.equipo);
    if (!eq || typeof eq.id !== "string") continue;
    const delArranque = window.__vennettPrecargas?.[eq.id];
    if (delArranque) {
      precargar(`ficha:${eq.id}`, () => delArranque);
      lanzadas += 1;
      continue;
    }
    precargarFicha(eq.id, {
      id: eq.id,
      nombre: typeof eq.nombre === "string" ? eq.nombre : eq.id,
      escudo: eq.escudo as never,
      casa: (eq.casa as never) ?? null,
      autor: typeof eq.autor === "string" ? eq.autor : null,
      esDueno: false,
    });
    lanzadas += 1;
  }
}

function aplicar(datos: unknown, pantalla?: string): void {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return;
  const d = datos as Objeto;
  const esModelo = "portada" in d || "estrategias" in d || "ficha_primera" in d
    || "resumen" in d || "ligas" in d || "ficha" in d;
  if (!esModelo) {
    // Forma de claves de caché (servidor anterior o de reserva): se siembra tal cual.
    for (const [clave, valor] of Object.entries(d)) sembrar(clave, valor);
    return;
  }
  const yo = comoObjeto(d.yo);
  if (yo) sembrar("yo", yo);
  const portada = comoObjeto(d.portada);
  if (portada) sembrar("portada", portada);
  const clasificacion = comoObjeto(d.clasificacion);
  if (clasificacion) {
    const alias = typeof yo?.alias === "string" ? yo.alias : null;
    if (pantalla === "mias") {
      if (alias) sembrar(`clasificacion:${alias}`, clasificacion);
    } else {
      sembrar("clasificacion:", clasificacion);
      precargarVecinasLiga(clasificacion);
    }
  }
  sembrar("jornadas-recientes", d.recientes);
  if (portada && comoObjeto(d.jornada)) {
    const enJuego = comoObjeto(portada.en_juego);
    if (enJuego && typeof enJuego.id === "number") sembrar(`jornada:${enJuego.id}`, d.jornada);
  }
  // La ficha primera se siembra antes de precargar: si ya está, la precarga no pide nada.
  const fichaPrimera = comoObjeto(d.ficha_primera);
  if (fichaPrimera && typeof fichaPrimera.id === "string") {
    sembrar(`ficha:${fichaPrimera.id}`, fichaPrimera);
    const rec = comoObjeto(fichaPrimera.receta);
    if (rec && d.preview_primera !== null && d.preview_primera !== undefined
      && !esParteError(d.preview_primera) && rec.id !== null && rec.id !== undefined) {
      sembrar(clavePreviewHoy(fichaPrimera.id, rec.id as string | number), d.preview_primera);
    }
  }
  if (Array.isArray(d.estrategias) && !esParteError(d.estrategias)) {
    sembrar("mis-estrategias", d.estrategias);
    precargarPrimerasFichas(d.estrategias);
  }
  sembrar("ventana", d.ventana);
  sembrar("seguimiento", d.seguimiento);
  sembrar("seguimiento:resumen", d.resumen);
  sembrar("catalogo-ampliado", d.catalogo);
  if (!esParteError(d.borrador_nueva)) fijar("borrador:nueva", d.borrador_nueva ?? null);
  const ficha = comoObjeto(d.ficha);
  if (ficha && typeof ficha.id === "string") {
    sembrar(`ficha:${ficha.id}`, ficha);
    sembrar(`ficha:dia:${ficha.id}`, d.dia);
  }
  sembrar("mis-ligas", d.ligas);
  const detalle = comoObjeto(d.detalle);
  if (detalle && typeof detalle.id === "string") sembrar(`liga:${detalle.id}`, detalle);
  sembrar("avisos", d.avisos);
}

let enEspera: { pantalla: string; datos: unknown } | null = null;

/** Siembra solo lo ya lanzado por el arranque, sin lanzar nada nuevo (al montar la sesión). */
export function adoptarArranquePantalla(): void {
  if (typeof window === "undefined") return;
  const destino = segmentoDeRuta();
  if (!destino || sembradas.has(destino)) return;
  asegurarPromesaSiembra();
  if (enEspera && enEspera.pantalla === destino) {
    sembradas.add(destino);
    aplicar(enEspera.datos, destino);
    completarSiembra();
    return;
  }
  const lanzada = window.__vennettPantalla;
  if (lanzada && lanzada.pantalla === destino) {
    sembradas.add(destino);
    void lanzada.promesa.then((datos) => aplicar(datos, destino)).catch(() => {}).finally(completarSiembra);
  } else {
    completarSiembra();
  }
}

/** Adopta la petición lanzada antes de hidratar o la lanza una sola vez por pantalla. */
export function sembrarPantalla(ruta?: string): void {
  if (typeof window === "undefined") return;
  const destino = ruta ?? segmentoDeRuta();
  if (!destino || sembradas.has(destino)) return;
  sembradas.add(destino);
  asegurarPromesaSiembra();
  if (enEspera && enEspera.pantalla === destino) {
    aplicar(enEspera.datos, destino);
    completarSiembra();
    return;
  }
  const lanzada = window.__vennettPantalla;
  if (lanzada && lanzada.pantalla === destino) {
    void lanzada.promesa.then((datos) => aplicar(datos, destino)).catch(() => {}).finally(completarSiembra);
    return;
  }
  const rutaPantalla = `/liga/pantalla/${destino}`;
  void llamar<Record<string, unknown>>(rutaPantalla)
    .then((datos) => { if (typeof datos !== "string") aplicar(datos, destino); })
    .catch(() => {})
    .finally(completarSiembra);
}

// La petición en vuelo se guarda tal cual llega, sin sembrar: sembrar antes de hidratar
// haría que la primera pintura no coincidiera con el HTML del servidor. Al montar, el
// efecto de sesión la siembra antes de que las pantallas pidan por su cuenta.
if (typeof window !== "undefined" && window.__vennettPantalla) {
  asegurarPromesaSiembra();
  const lanzada = window.__vennettPantalla;
  void lanzada.promesa
    .then((datos) => { enEspera = { pantalla: lanzada.pantalla, datos }; })
    .catch(() => {});
}
