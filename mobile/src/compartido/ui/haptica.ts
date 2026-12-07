import * as Haptics from "expo-haptics";

/** Toque seco mínimo de selección (gráfica, jornadas, píldoras y deslizadores). Silencioso si el motor no está disponible. */
export function hapticaSeleccion() {
  try {
    void Haptics.selectionAsync().catch(() => {});
  } catch {
    // Sin módulo nativo compilado o sin motor háptico: no interrumpe la interacción.
  }
}

/** Pulso breve de confirmación tras guardar o apuntar una estrategia. */
export function hapticaExito() {
  try {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  } catch {
    // Silencioso fuera de dispositivo físico.
  }
}

/** Doble pulso corto si falla un guardado o una operación importante. */
export function hapticaError() {
  try {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  } catch {
    // Silencioso fuera de dispositivo físico.
  }
}
