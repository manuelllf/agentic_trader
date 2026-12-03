/**
 * Los cinco widgets W1 a W5 del plan. Su código nativo (WidgetKit y Glance) llega en F11; aquí solo
 * queda el registro para que las rutas y las pruebas sepan qué existe.
 */
export const WIDGETS = [
  { id: "w1-mi-semana", nombre: "Mi semana", plataformas: "iPhone pequeño, Android 2×2" },
  { id: "w2-mi-semana-ventana", nombre: "Mi semana con ventana", plataformas: "iPhone pequeño, Android 2×2" },
  { id: "w3-mis-estrategias", nombre: "Mis estrategias", plataformas: "iPhone mediano, Android 4×2" },
  { id: "w4-bloqueo", nombre: "Bloqueo", plataformas: "solo iPhone" },
  { id: "w5-configurar", nombre: "Configurar widget", plataformas: "iPhone por intención, Android con pantalla" },
] as const;
