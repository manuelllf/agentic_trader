import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SvgXml } from "react-native-svg";
import { useLocale, useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import type { FactorTotp } from "@/compartido/plataforma/puertos";
import { etiquetaMetodo, fechaMetodo } from "@/compartido/sesion/metodos";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { HojaAcciones } from "@/compartido/ui/HojaAcciones";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { CampoCuenta, MarcoCuenta } from "./Marco";

type Estado =
  | { paso: "off"; metodos: FactorTotp[] }
  | { paso: "codigo"; factorId: string; metodos: FactorTotp[] }
  | { paso: "hecho"; metodos: FactorTotp[] };

type Alta = { factorId: string; qr: string; secreto: string; nombre: string; metodos: FactorTotp[] };
type Objetivo = { tipo: "metodo"; metodo: FactorTotp; indice: number } | { tipo: "todo" } | null;

const LONGITUD_CODIGO = 6;
const MAX_NOMBRE = 30;

/** El QR llega como una imagen SVG en un enlace de datos; se pinta tal cual. */
function svgDeQr(qr: string): string {
  const coma = qr.indexOf(",");
  return coma < 0 ? qr : decodeURIComponent(qr.slice(coma + 1));
}

/** Verificación en dos pasos (R33): métodos con nombre, alta con respaldo y quitar sin mentir. */
export function PantallaDosPasos() {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const sesiones = useSesiones();
  const aviso = useToast();
  const cliente = useQueryClient();
  const { color } = useTema();
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verQr, setVerQr] = useState(false);
  const [alta, setAlta] = useState<Alta | null>(null);
  const [nombre, setNombre] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [objetivo, setObjetivo] = useState<Objetivo>(null);

  const estado = useQuery({
    queryKey: ["cuenta", "dos-pasos"],
    staleTime: 60_000,
    gcTime: 0,
    queryFn: async (): Promise<Estado> => {
      const factores = await sesiones.factoresTotp();
      const metodos = factores.filter((f) => f.verificado);
      const niveles = await sesiones.niveles();
      if (niveles.actual === "aal2") return { paso: "hecho", metodos };
      // Un alta a medias no se enseña ni bloquea: se retira sin tocar los verificados.
      for (const f of factores.filter((x) => !x.verificado)) {
        await sesiones.desinscribirTotp(f.id).catch(() => undefined);
      }
      const primero = metodos[0];
      if (primero) return { paso: "codigo", factorId: primero.id, metodos };
      return { paso: "off", metodos };
    },
  });

  // Tras verificar o quitar se quita primero la caché de métodos: mientras se relee no
  // se enseña el estado anterior como si fuera el real. Si la relectura falla, la
  // consulta queda en error y se enseña el error con reintento (nunca el estado viejo).
  const recargar = async () => {
    cliente.removeQueries({ queryKey: ["cuenta", "dos-pasos"] });
    void cliente.invalidateQueries({ queryKey: ["liga", "yo"] });
    return estado.refetch();
  };

  const verificar = useMutation({
    mutationFn: async (factorId: string) => {
      await sesiones.verificarTotp(factorId, codigo.trim());
      await sesiones.refrescar();
    },
    onSuccess: async () => {
      setCodigo("");
      setError(null);
      setAlta(null);
      const resultado = await recargar();
      if (!resultado.isError) aviso.mostrar({ texto: t("account_verif_activada") });
    },
    onError: () => setError(t("account_codigo_invalido")),
  });

  const empezarAlta = async (respaldo: boolean, metodos: FactorTotp[]) => {
    if (ocupado) return;
    const defecto = respaldo
      ? t("account_metodo_n", { n: metodos.length + 1 })
      : t("account_metodo_movil");
    if (metodos.some((m) => m.nombre?.trim().toLowerCase() === defecto.trim().toLowerCase())) {
      setError(t("account_metodo_nombre_duplicado"));
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      const nueva = await sesiones.inscribirTotp(defecto);
      setNombre(defecto);
      setAlta({ factorId: nueva.id, qr: nueva.qr, secreto: nueva.secreto, nombre: defecto, metodos });
    } catch {
      setError(t("account_verificacion_preparar_fallo"));
    } finally {
      setOcupado(false);
    }
  };

  const aplicarNombre = () => {
    if (!alta || ocupado) return;
    const nuevo = nombre.trim().slice(0, MAX_NOMBRE);
    if (!nuevo) {
      setNombre(alta.nombre);
      return;
    }
    if (nuevo.toLowerCase() === alta.nombre.trim().toLowerCase()) {
      setNombre(nuevo);
      return;
    }
    if (alta.metodos.some((m) => m.nombre?.trim().toLowerCase() === nuevo.toLowerCase())) {
      setError(t("account_metodo_nombre_duplicado"));
      setNombre(alta.nombre);
      return;
    }
    const anterior = alta;
    setOcupado(true);
    void (async () => {
      try {
        await sesiones.desinscribirTotp(anterior.factorId).catch(() => undefined);
        const nueva = await sesiones.inscribirTotp(nuevo);
        setNombre(nuevo);
        setAlta({ factorId: nueva.id, qr: nueva.qr, secreto: nueva.secreto, nombre: nuevo, metodos: anterior.metodos });
      } catch {
        // La anterior ya se borró (o la nueva no llegó): su QR apunta a un factor
        // que no existe. Se suelta el alta y se relee la realidad para enseñar el
        // estado verdadero y poder empezar otra vez, nunca el alta muerta.
        setAlta(null);
        setNombre(nuevo);
        await recargar();
        setError(t("account_verificacion_preparar_fallo"));
      } finally {
        setOcupado(false);
      }
    })();
  };

  // Quita y vuelve a leer la realidad: si algo falló a la mitad, queda lo que de verdad hay.
  const quitar = async (metodo: FactorTotp | null, metodos: FactorTotp[]) => {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    let fallo = false;
    try {
      for (const m of metodo ? [metodo] : metodos) {
        try {
          await sesiones.desinscribirTotp(m.id);
        } catch {
          fallo = true;
        }
      }
      await sesiones.refrescar().catch(() => undefined);
      const resultado = await recargar();
      if (resultado.isError) return;
      if (fallo) setError(t("system_operation_failed"));
      else if (metodo) aviso.mostrar({ texto: t("account_metodo_quitado") });
      else aviso.mostrar({ texto: t("account_verificacion_quitada") });
    } finally {
      setOcupado(false);
    }
  };

  // Con la consulta en error no manda ningún dato anterior: la pantalla es el error.
  const actual = estado.isError ? undefined : estado.data;
  const factorParaCodigo = alta?.factorId ?? (actual?.paso === "codigo" ? actual.factorId : null);
  const puede = factorParaCodigo !== null && codigo.trim().length === LONGITUD_CODIGO && !verificar.isPending;

  const bloqueCodigo = (titulo: string) => (
    <View style={styles.bloque}>
      <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{titulo}</Text>
      <CampoCuenta
        value={codigo}
        onChangeText={(v) => {
          setCodigo(v.replace(/\D/g, "").slice(0, LONGITUD_CODIGO));
          setError(null);
        }}
        keyboardType="number-pad"
        maxLength={LONGITUD_CODIGO}
        textContentType="oneTimeCode"
        returnKeyType="done"
        onSubmitEditing={() => {
          if (puede && factorParaCodigo) verificar.mutate(factorParaCodigo);
        }}
        accessibilityLabel={t("account_verif_codigo_cab")}
        style={styles.codigoCampo}
      />
      <Mensaje texto={error} />
      <Boton
        texto={verificar.isPending ? t("account_comprobando") : t("account_verificar")}
        onPress={() => factorParaCodigo && verificar.mutate(factorParaCodigo)}
        deshabilitado={!puede}
      />
      {alta ? <Text style={[styles.mini, { color: color.muted }]}>{t("app_cuenta_verif_apps")}</Text> : null}
    </View>
  );

  return (
    <MarcoCuenta titulo={t("account_titulo_verificacion")}>
      {estado.isPending && !alta ? <ActivityIndicator color={color.muted} style={styles.cargando} /> : null}
      {estado.isError && !alta ? (
        <View>
          <Mensaje texto={t("account_verificacion_preparar_fallo")} />
          <Boton texto={t("account_reintentar")} secundario onPress={() => { void estado.refetch(); }} />
        </View>
      ) : null}

      {actual?.paso === "off" && !alta ? (
        <View style={styles.bloque}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
            {t("account_titulo_verificacion")}
          </Text>
          <Text style={[styles.frase, { color: color.ink2 }]}>{t("account_verif_off_frase")}</Text>
          <Mensaje texto={error} />
          <Boton
            texto={t("account_verif_activar")}
            onPress={() => void empezarAlta(false, actual.metodos)}
            deshabilitado={ocupado}
          />
        </View>
      ) : null}

      {alta ? (
        <>
          <View style={styles.bloque}>
            <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("app_cuenta_verif_paso1")}</Text>
            <Text style={[styles.etiqueta, { color: color.muted }]}>{t("account_metodo_nombre")}</Text>
            <CampoCuenta
              value={nombre}
              onChangeText={(v) => setNombre(v.slice(0, MAX_NOMBRE))}
              onBlur={aplicarNombre}
              maxLength={MAX_NOMBRE}
              editable={!ocupado}
              accessibilityLabel={t("account_metodo_nombre")}
              returnKeyType="done"
            />
            <Mensaje texto={error} />
            <View style={styles.botones}>
              <Boton
                secundario
                texto={t("app_dos_pasos_abrir_app")}
                onPress={() => {
                  const limpio = alta.secreto.replace(/\s/g, "");
                  const uri = `otpauth://totp/Vennett?secret=${encodeURIComponent(limpio)}&issuer=Vennett`;
                  void Linking.openURL(uri).catch(() => aviso.mostrar({ texto: t("system_operation_failed") }));
                }}
              />
              <Boton
                neutro
                texto={t("app_cuenta_verif_copiar_clave")}
                onPress={() => {
                  void Clipboard.setStringAsync(alta.secreto.replace(/\s/g, ""))
                    .then(() => aviso.mostrar({ texto: t("account_clave_copiada") }))
                    .catch(() => aviso.mostrar({ texto: t("system_operation_failed") }));
                }}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setVerQr((v) => !v)}
              hitSlop={8}
              style={styles.enlace}
            >
              <Text style={[styles.enlaceTexto, { color: color.accent }]}>
                {verQr ? t("app_cuenta_verif_ocultar_qr") : t("app_cuenta_verif_ver_qr")}
              </Text>
            </Pressable>
            {verQr ? (
              <View style={styles.qrBloque}>
                <View style={styles.qr}>
                  <SvgXml xml={svgDeQr(alta.qr)} width={196} height={196} accessibilityLabel={t("account_qr_alt")} />
                </View>
                <Text selectable style={[styles.secreto, { color: color.ink, backgroundColor: color.surface2 }]}>
                  {alta.secreto.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ")}
                </Text>
              </View>
            ) : null}
          </View>
          {bloqueCodigo(t("app_cuenta_verif_paso2"))}
        </>
      ) : actual?.paso === "codigo" ? (
        bloqueCodigo(t("account_verif_codigo_cab"))
      ) : null}

      {actual?.paso === "hecho" && !alta ? (
        <View style={styles.bloque}>
          <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>{t("account_verif_activada")}</Text>
          <Text style={[styles.frase, { color: color.ink2 }]}>{t("app_cuenta_verif_activa_desc")}</Text>
          <Mensaje texto={error} />
          <View style={styles.lista}>
            {actual.metodos.map((metodo, i) => (
              <View key={metodo.id} style={styles.filaMetodo}>
                <View style={styles.filaTexto}>
                  <Text style={[styles.metodoNombre, { color: color.ink }]}>
                    {etiquetaMetodo(metodo, i, t)}
                  </Text>
                  {!!fechaMetodo(metodo, t, idioma) && (
                    <Text style={[styles.mini, { color: color.muted }]}>{fechaMetodo(metodo, t, idioma)}</Text>
                  )}
                </View>
                {actual.metodos.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("account_quitar_metodo_etiqueta", { nombre: etiquetaMetodo(metodo, i, t) })}
                    disabled={ocupado}
                    hitSlop={8}
                    onPress={() => setObjetivo({ tipo: "metodo", metodo, indice: i })}
                    style={styles.quitar}
                  >
                    <Text style={[styles.quitarTexto, { color: color.bad }]}>{t("app_ventana_quitar")}</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
          <Boton
            neutro={actual.metodos.length > 1}
            texto={t("account_anadir_respaldo")}
            onPress={() => void empezarAlta(true, actual.metodos)}
            deshabilitado={ocupado}
          />
          <Pressable
            accessibilityRole="button"
            disabled={ocupado}
            onPress={() => setObjetivo({ tipo: "todo" })}
            style={styles.enlace}
          >
            <Text style={[styles.enlaceTexto, { color: color.bad }]}>{t("account_quitar_verificacion")}</Text>
          </Pressable>
        </View>
      ) : null}

      <HojaAcciones
        visible={objetivo !== null}
        titulo={
          objetivo?.tipo === "todo"
            ? t("account_quitar_verificacion_titulo")
            : t("account_quitar_metodo_titulo")
        }
        descripcion={
          objetivo?.tipo === "todo"
            ? t("account_quitar_verificacion_confirmar")
            : objetivo?.tipo === "metodo"
              ? t("account_quitar_metodo_texto", { nombre: etiquetaMetodo(objetivo.metodo, objetivo.indice, t) })
              : undefined
        }
        acciones={[
          {
            texto: objetivo?.tipo === "todo" ? t("account_apagar_boton") : t("app_ventana_quitar"),
            destructiva: true,
            onPress: () => {
              if (objetivo?.tipo === "metodo" && actual?.paso === "hecho") {
                void quitar(objetivo.metodo, actual.metodos);
              } else if (objetivo?.tipo === "todo" && actual?.paso === "hecho") {
                void quitar(null, actual.metodos);
              }
            },
          },
        ]}
        onCerrar={() => setObjetivo(null)}
      />
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  cargando: { paddingVertical: 32 },
  bloque: { gap: 12 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
  botones: { gap: 10, marginTop: 4 },
  enlace: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
  enlaceTexto: { fontSize: 15, fontWeight: "600" },
  etiqueta: { fontSize: 13, fontWeight: "600" },
  qrBloque: { gap: 10, alignItems: "center", paddingVertical: 4 },
  qr: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 14 },
  secreto: { width: "100%", padding: 14, borderRadius: 14, fontSize: 17, fontVariant: ["tabular-nums"], textAlign: "center", letterSpacing: 1 },
  codigoCampo: { textAlign: "center", fontSize: 24, letterSpacing: 7, fontVariant: ["tabular-nums"] },
  mini: { fontSize: 13, lineHeight: 18 },
  lista: { gap: 2 },
  filaMetodo: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingVertical: 6 },
  filaTexto: { flex: 1, gap: 2 },
  metodoNombre: { fontSize: 16, fontWeight: "600" },
  quitar: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  quitarTexto: { fontSize: 15, fontWeight: "600" },
});
