import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { refrescarWidgets } from "@/compartido/widgets/refrescar";
import { entorno } from "@/infra/entorno";
import { sesiones } from "@/infra/sesion";
import { widgets } from "@/infra/widgets";

export const TAREA_WIDGETS = "vennett-widgets";

/** Lee la sesión actual y repinta los widgets con la instantánea más reciente. */
export async function refrescarWidgetsAhora(): Promise<void> {
  const sesion = await sesiones.obtener();
  await refrescarWidgets({ apiUrl: entorno.apiUrl, token: sesion?.access_token ?? null, widgets });
}

// El sistema despierta esta tarea cuando le parece (15 minutos como mínimo; a veces, horas).
TaskManager.defineTask(TAREA_WIDGETS, async () => {
  await refrescarWidgetsAhora();
  return BackgroundTask.BackgroundTaskResult.Success;
});

export async function registrarTareaWidgets(): Promise<void> {
  await BackgroundTask.registerTaskAsync(TAREA_WIDGETS, { minimumInterval: 15 });
}
