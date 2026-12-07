import { useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useTranslations } from "use-intl";
import { Boton } from "@/compartido/ui/Boton";
import { Hoja } from "@/compartido/ui/Hoja";
import { Segmento } from "@/compartido/ui/Segmento";
import { useToast } from "@/compartido/toast/ProveedorToast";
import type { FichaApi } from "../modelo/tipos";
import {
  extraerDatosTarjeta,
  modosDisponibles,
  nombreArchivoTarjeta,
  type ModoTarjeta,
  type TemaTarjeta,
} from "../modelo/tarjeta";
import { TARJETA_H, TARJETA_W, TarjetaCompartirSvg, type SvgExportable } from "./TarjetaCompartirSvg";

/** Hoja para compartir tarjeta de resultado (maqueta R25). */
export function HojaCompartir({
  ficha,
  locale,
  visible,
  onCerrar,
}: {
  ficha: FichaApi;
  locale: "es" | "en";
  visible: boolean;
  onCerrar: () => void;
}) {
  const t = useTranslations();
  const aviso = useToast();
  const svgRef = useRef<SvgExportable | null>(null);
  const modos = useMemo(() => modosDisponibles(ficha), [ficha]);

  const [tema, setTema] = useState<TemaTarjeta>("petrol");
  const [modoElegido, setModoElegido] = useState<ModoTarjeta>(modos[0] ?? "semana");
  const [exportando, setExportando] = useState(false);

  const modoActivo: ModoTarjeta = modos.includes(modoElegido) ? modoElegido : (modos[0] ?? "semana");
  const datos = useMemo(
    () => extraerDatosTarjeta(ficha, modoActivo, locale, t),
    [ficha, modoActivo, locale, t],
  );

  async function alCompartir() {
    if (!datos || exportando) return;
    const nodo = svgRef.current;
    if (!nodo || typeof nodo.toDataURL !== "function") {
      aviso.mostrar({ texto: t("ficha_compartir_error") });
      return;
    }

    setExportando(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        nodo.toDataURL?.(
          (res) => (res ? resolve(res) : reject(new Error("empty"))),
          { width: TARJETA_W * 3, height: TARJETA_H * 3 },
        );
      });

      const nombreArchivo = nombreArchivoTarjeta(ficha.nombre);
      const archivo = new File(Paths.cache, nombreArchivo);
      archivo.create({ overwrite: true, intermediates: true });
      await archivo.write(base64, { encoding: "base64" });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(archivo.uri, {
          mimeType: "image/png",
          UTI: "public.png",
          dialogTitle: `${ficha.nombre}, Vennett`,
        });
      }
    } catch {
      aviso.mostrar({ texto: t("ficha_compartir_error") });
    } finally {
      setExportando(false);
    }
  }

  return (
    <Hoja visible={visible} titulo={t("ficha_compartir_titulo")} onCerrar={onCerrar}>
      {datos && <TarjetaCompartirSvg datos={datos} tema={tema} svgRef={svgRef} />}

      <View style={styles.controles}>
        <Segmento
          compacto
          valor={tema}
          alElegir={setTema}
          opciones={[
            { valor: "petrol", texto: t("ficha_compartir_petroleo") },
            { valor: "paper", texto: t("ficha_compartir_claro") },
          ]}
        />
        {modos.length > 1 && (
          <Segmento
            compacto
            valor={modoActivo}
            alElegir={setModoElegido}
            opciones={[
              { valor: "semana", texto: t("ficha_compartir_semana") },
              { valor: "temporada", texto: t("ficha_compartir_temporada") },
            ]}
          />
        )}
      </View>

      <Boton
        texto={exportando ? t("ficha_compartir_generando") : t("ficha_compartir_enviar")}
        deshabilitado={!datos || exportando}
        onPress={alCompartir}
      />
    </Hoja>
  );
}

const styles = StyleSheet.create({
  controles: { gap: 10 },
});
