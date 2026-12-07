import { guardarInstantanea } from "../../modules/vennett-widgets";
import type { Widgets } from "@/compartido/plataforma/puertos";

// Escribe en el módulo nativo (WidgetKit en iOS, Glance en Android); fuera de build nativo no hace nada.
export const widgets: Widgets = {
  guardar: (instantanea) => {
    guardarInstantanea(instantanea);
  },
};
