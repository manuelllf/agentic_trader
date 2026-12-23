import type { HerramientaAny } from "../herramienta";
import { buscarArticulos, leerArticulo } from "./blog";
import { calculadoraFinanciera } from "./calculadora";
import { catalogoDeEstrategias, comprobarBorrador } from "./estrategias";
import { guiaDelGlosario } from "./guias";
import { clasificacionLiga, estrategiasDeLaCasa, historialDeLaCasa } from "./liga";
import { detallePantalla, listaPantallas } from "./pantallas";

/** Catálogo del MCP público: añadir una herramienta es añadir una línea. */
export const HERRAMIENTAS_PUBLICAS: HerramientaAny[] = [
  clasificacionLiga,
  estrategiasDeLaCasa,
  calculadoraFinanciera,
  buscarArticulos,
  leerArticulo,
  guiaDelGlosario,
  catalogoDeEstrategias,
  comprobarBorrador,
  listaPantallas,
  detallePantalla,
  historialDeLaCasa,
];
