import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useExportarDatos } from "../consultas/cuenta";

const NOMBRE_ARCHIVO = "vennett-mis-datos.json";

/** Pide «mis datos», los guarda en un archivo temporal y abre la hoja de compartir del sistema. */
export function useDescargarMisDatos() {
  const exportar = useExportarDatos();
  return {
    cargando: exportar.isPending,
    descargar: async () => {
      const datos = await exportar.mutateAsync();
      const archivo = new File(Paths.cache, NOMBRE_ARCHIVO);
      archivo.create({ overwrite: true, intermediates: true });
      await archivo.write(JSON.stringify(datos, null, 2));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(archivo.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: NOMBRE_ARCHIVO });
      }
    },
  };
}
