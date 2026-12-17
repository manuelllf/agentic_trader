import { Pressable, StyleSheet, Text, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useUrlWeb } from "@/compartido/api/Api";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Chevron, Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useAsistentes, useRecursoMcp } from "../consultas/asistentes";
import {
  PROVEEDORES,
  fechaConectado,
  nombreAsistente,
  proveedorPorNombre,
  proveedoresLibres,
  urlMcp,
  urlPaginaMcp,
} from "../modelo/asistentes";
import { BotonCopiarDireccion, CabeceraGrupo, EspacioGrupo, useCopiar } from "./ComponentesAsistentes";
import { MarcoCuenta, Pie } from "./Marco";
import { MarcaProveedor } from "./MarcasAsistentes";

function EsqueletoAsistentes() {
  const { color } = useTema();
  return (
    <View style={[styles.esqueleto, { backgroundColor: color.surface }]}>
      {[0, 1].map((i) => (
        <View key={i} style={styles.esqueletoFila}>
          <Esqueleto alto={16} ancho={i === 0 ? "58%" : "44%"} />
          <Esqueleto alto={12} ancho="36%" />
        </View>
      ))}
    </View>
  );
}

/** Asistentes de IA (cuenta): los conectados, los que faltan por conectar y la dirección para copiar. */
export function PantallaAsistentes() {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const webUrl = useUrlWeb();
  const { color } = useTema();
  const dentro = useSesion().estado === "dentro";
  const recurso = useRecursoMcp();
  const datos = useAsistentes(dentro && recurso.data === true);
  const { copiado, copiar } = useCopiar();

  if (recurso.data === false) return null;

  let cuerpo: React.ReactNode;
  if (!dentro) {
    cuerpo = <Pie>{t("auth_cuentas_cerradas")}</Pie>;
  } else if (datos.isPending) {
    cuerpo = <EsqueletoAsistentes />;
  } else if (datos.isError || !datos.data) {
    cuerpo = (
      <View style={styles.error}>
        <Mensaje texto={t("app_cuenta_asistentes_error_cargar")} />
        <Boton secundario texto={t("account_reintentar")} onPress={() => void datos.refetch()} />
      </View>
    );
  } else {
    const { asistentes } = datos.data;
    const libres = proveedoresLibres(asistentes.map((a) => proveedorPorNombre(a.nombre)));
    cuerpo = (
      <View>
        {asistentes.length > 0 && (
          <EspacioGrupo>
            <Lista sangria={57}>
              {asistentes.map((asistente) => {
                const cuando = fechaConectado(asistente.conectadoEn, locale);
                return (
                  <Fila
                    key={asistente.clientId}
                    titulo={nombreAsistente(asistente, t("app_cuenta_asistentes_sin_nombre"))}
                    subtitulo={cuando ? t("app_cuenta_asistentes_conectado", { fecha: cuando }) : undefined}
                    inicio={<MarcaProveedor proveedor={proveedorPorNombre(asistente.nombre)} />}
                    final={<Chevron />}
                    alPulsar={() => router.push({ pathname: "/cuenta/asistentes/detalle", params: { cliente: asistente.clientId } })}
                  />
                );
              })}
            </Lista>
            {libres.length > 0 && <CabeceraGrupo>{t("app_cuenta_asistentes_conectar_otro")}</CabeceraGrupo>}
          </EspacioGrupo>
        )}

        {libres.length > 0 && (
          <EspacioGrupo>
            <Lista sangria={57}>
              {libres.map((id) => {
                const prov = PROVEEDORES[id];
                return (
                  <Fila
                    key={id}
                    titulo={prov.nombre}
                    subtitulo={t(prov.dispKey)}
                    inicio={<MarcaProveedor proveedor={id} />}
                    final={<Chevron />}
                    alPulsar={() => router.push({ pathname: "/cuenta/asistentes/guia", params: { proveedor: id } })}
                  />
                );
              })}
            </Lista>
          </EspacioGrupo>
        )}

        <Pie>{t("app_cuenta_asistentes_pie_otros")}</Pie>
        <BotonCopiarDireccion
          valor={urlMcp(webUrl)}
          etiquetaCopiar={t("app_cuenta_asistentes_copiar")}
          etiquetaCopiado={t("app_cuenta_asistentes_copiada")}
          copiado={copiado}
          alCopiar={() => void copiar(urlMcp(webUrl))}
        />
        {asistentes.length === 0 && (
          <Pressable
            accessibilityRole="link"
            onPress={() => void WebBrowser.openBrowserAsync(urlPaginaMcp(webUrl, locale))}
            hitSlop={8}
            style={({ pressed }) => [styles.enlace, !pressed ? undefined : { opacity: 0.65 }]}
          >
            <Text style={[styles.enlaceTexto, { color: color.accent }]}>
              {t("app_cuenta_asistentes_ver_que_puede_hacer")}
            </Text>
          </Pressable>
        )}
      </View>
    );
  }

  return (
    <MarcoCuenta titulo={t("app_cuenta_asistentes_titulo")}>
      <View>{cuerpo}</View>
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  esqueleto: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 14, marginTop: 20 },
  esqueletoFila: { gap: 8 },
  error: { gap: 12, marginTop: 20 },
  enlace: { alignSelf: "flex-end", marginTop: 6, minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  enlaceTexto: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
});
