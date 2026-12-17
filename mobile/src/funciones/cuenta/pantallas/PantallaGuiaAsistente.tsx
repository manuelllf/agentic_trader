import { StyleSheet, Text, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useUrlWeb } from "@/compartido/api/Api";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { useRecursoMcp } from "../consultas/asistentes";
import { PROVEEDORES, proveedorPorId, urlMcp } from "../modelo/asistentes";
import { BotonCopiarDireccion, CabeceraGrupo, useCopiar } from "./ComponentesAsistentes";
import { MarcoCuenta, Pie } from "./Marco";
import { MarcaProveedor } from "./MarcasAsistentes";

/** Guía de un proveedor: pasos en su web, la dirección de Vennett y el atajo de copiar y abrir. */
export function PantallaGuiaAsistente({ proveedor }: { proveedor: string | undefined }) {
  const t = useTranslations();
  const router = useRouter();
  const webUrl = useUrlWeb();
  const { color } = useTema();
  const recurso = useRecursoMcp();
  const direccion = urlMcp(webUrl);
  const copiaUrl = useCopiar();
  const copiaCliente = useCopiar();

  const id = proveedorPorId(proveedor);

  if (recurso.data === false) return null;

  if (!id) {
    return (
      <MarcoCuenta titulo={t("app_cuenta_asistentes_titulo")}>
        <Boton secundario texto={t("app_cuenta_asistentes_volver")} onPress={() => router.replace("/cuenta/asistentes")} />
      </MarcoCuenta>
    );
  }

  const prov = PROVEEDORES[id];
  const copiarYAbrir = async () => {
    await copiaUrl.copiar(direccion);
    void WebBrowser.openBrowserAsync(prov.url);
  };

  return (
    <MarcoCuenta titulo={t("app_cuenta_asistentes_titulo")}>
      <View style={styles.quien}>
        <MarcaProveedor proveedor={id} tam="xl" />
        <View style={styles.quienTexto}>
          <Text style={[styles.nombre, { color: color.ink }]}>{prov.nombre}</Text>
          <Text style={[styles.disp, { color: color.muted }]}>{t(prov.dispKey)}</Text>
        </View>
      </View>

      <View style={styles.pasos}>
        {prov.pasosKeys.map((clave, indice) => (
          <View key={clave} style={styles.paso}>
            <View style={[styles.numero, { backgroundColor: color.accentBg }]}>
              <Text style={[styles.numeroTexto, { color: color.accent }]}>{indice + 1}</Text>
            </View>
            <Text style={[styles.pasoTexto, { color: color.ink }]}>{t(clave)}</Text>
          </View>
        ))}
      </View>

      <BotonCopiarDireccion
        valor={direccion}
        etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
        etiquetaCopiado={t("app_cuenta_asistentes_copiada")}
        copiado={copiaUrl.copiado}
        alCopiar={() => void copiaUrl.copiar(direccion)}
      />

      {prov.clientId && (
        <View>
          <CabeceraGrupo>{t("app_cuenta_asistentes_id_cliente")}</CabeceraGrupo>
          <BotonCopiarDireccion
            valor={prov.clientId}
            etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
            etiquetaCopiado={t("app_cuenta_asistentes_copiado")}
            copiado={copiaCliente.copiado}
            alCopiar={() => void copiaCliente.copiar(prov.clientId!)}
          />
        </View>
      )}

      <View style={styles.abrir}>
        <Boton texto={t("app_cuenta_asistentes_copiar_y_abrir", { web: prov.web })} onPress={() => void copiarYAbrir()} />
      </View>
      <Pie>{t(prov.notaKey)}</Pie>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  quien: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 6 },
  quienTexto: { flex: 1, minWidth: 0, gap: 2 },
  nombre: { fontSize: 20, lineHeight: 25, fontWeight: "600", letterSpacing: -0.2 },
  disp: { fontSize: 13, lineHeight: 18 },
  pasos: { marginTop: 12 },
  paso: { flexDirection: "row", gap: 12, paddingVertical: 9 },
  numero: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  numeroTexto: { fontSize: 12.5, lineHeight: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
  pasoTexto: { flex: 1, fontSize: 15, lineHeight: 21 },
  abrir: { marginTop: 12 },
});
