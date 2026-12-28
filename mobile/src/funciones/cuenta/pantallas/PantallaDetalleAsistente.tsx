import { useEffect, useState, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Esqueleto } from "@/compartido/ui/Esqueleto";
import { Interruptor } from "@/compartido/ui/Interruptor";
import { Lista } from "@/compartido/ui/Lista";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { useYo } from "@/compartido/liga/datos";
import {
  useAsistentes, useConfirmarPermisoMcp, useDesconectarAsistente, useGuardarPermisoMcp, useRecursoMcp,
} from "../consultas/asistentes";
import { fechaConectado, nombreAsistente, proveedorPorNombre } from "../modelo/asistentes";
import { CabeceraGrupo, EspacioGrupo } from "./ComponentesAsistentes";
import { MarcoCuenta, Pie } from "./Marco";
import { MarcaProveedor } from "./MarcasAsistentes";

const ANDROID = Platform.OS === "android";

function FilaPermiso({ inicio, titulo, descripcion, final }: { inicio?: ReactNode; titulo: string; descripcion?: string; final?: ReactNode }) {
  const { color } = useTema();
  return (
    <View style={styles.permiso}>
      {inicio}
      <View style={styles.permisoTexto}>
        <Text style={{ color: color.ink, fontSize: 17, lineHeight: 22 }}>{titulo}</Text>
        {descripcion ? <Text style={{ color: color.muted, fontSize: 15, lineHeight: 20, marginTop: 1 }}>{descripcion}</Text> : null}
      </View>
      {final}
    </View>
  );
}

/** Detalle de un asistente conectado: qué puede leer, el interruptor de borradores y desconectar. */
export function PantallaDetalleAsistente({ cliente }: { cliente: string | undefined }) {
  const t = useTranslations();
  const locale = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const aviso = useToast();
  const { color, esquema } = useTema();
  const dentro = useSesion().estado === "dentro";
  const recurso = useRecursoMcp();
  const datos = useAsistentes(dentro && recurso.data === true);
  const guardar = useGuardarPermisoMcp();
  const confirmar = useConfirmarPermisoMcp();
  const yo = useYo(dentro);
  const desconectar = useDesconectarAsistente();
  const [confirmando, setConfirmando] = useState(false);
  const [errorPermiso, setErrorPermiso] = useState<string | null>(null);
  const [errorRevocar, setErrorRevocar] = useState(false);

  const asistente = datos.data?.asistentes.find((a) => a.clientId === cliente);

  // Si ya no está conectado (p. ej. tras desconectar), se vuelve a la lista, como en la web.
  useEffect(() => {
    if (datos.data && cliente !== undefined && !asistente) {
      router.replace("/cuenta/asistentes");
    }
  }, [datos.data, cliente, asistente, router]);

  if (recurso.data === false) return null;

  let cuerpo: ReactNode;
  if (!dentro) {
    cuerpo = <Pie>{t("auth_cuentas_cerradas")}</Pie>;
  } else if (datos.isPending || (datos.data && !asistente)) {
    cuerpo = (
      <View style={[styles.esqueleto, { backgroundColor: color.surface }]}>
        <Esqueleto alto={16} ancho="58%" />
        <Esqueleto alto={12} ancho="36%" />
      </View>
    );
  } else if (datos.isError || !datos.data || !asistente) {
    cuerpo = (
      <View style={styles.error}>
        <Mensaje texto={t("app_cuenta_asistentes_error_cargar")} />
        <Boton secundario texto={t("account_reintentar")} onPress={() => void datos.refetch()} />
      </View>
    );
  } else {
    const nombre = nombreAsistente(asistente, t("app_cuenta_asistentes_sin_nombre"));
    const cuando = fechaConectado(asistente.conectadoEn, locale);
    const borradores = Boolean(datos.data.permisos[asistente.clientId]);
    const revocando = desconectar.isPending;
    const tintaPeligro = esquema === "oscuro" ? "#2A0E08" : "#FFFFFF";

    const confirmado = Boolean(datos.data.confirmados[asistente.clientId]);

    const confirmarAsistente = () => {
      setErrorPermiso(null);
      confirmar.mutate(asistente.clientId, {
        onError: () => setErrorPermiso(t("app_cuenta_asistentes_error_confirmar", { nombre })),
      });
    };

    const cambiarBorradores = (activo: boolean) => {
      setErrorPermiso(null);
      guardar.mutate(
        { clientId: asistente.clientId, borradores: activo },
        { onError: () => setErrorPermiso(t("app_cuenta_asistentes_error_borradores", { nombre })) },
      );
    };

    const ejecutarDesconexion = () => {
      setErrorRevocar(false);
      desconectar.mutate(asistente.clientId, {
        onSuccess: () => {
          aviso.mostrar({ texto: t("app_cuenta_asistentes_desconectado", { nombre }) });
          router.replace("/cuenta/asistentes");
        },
        onError: () => setErrorRevocar(true),
      });
    };

    cuerpo = (
      <View>
        <View style={styles.quien}>
          <MarcaProveedor proveedor={proveedorPorNombre(asistente.nombre)} tam="xl" />
          <View style={styles.quienTexto}>
            <Text numberOfLines={2} style={[styles.nombre, { color: color.ink }]}>{nombre}</Text>
            {cuando && <Text style={[styles.cuando, { color: color.muted }]}>{t("app_cuenta_asistentes_conectado", { fecha: cuando })}</Text>}
          </View>
        </View>

        <CabeceraGrupo>{t("app_cuenta_asistentes_puede_leer")}</CabeceraGrupo>
        <Lista>
          <FilaPermiso
            titulo={t("app_cuenta_asistentes_leer_estrategias")}
            inicio={<Text style={[styles.marca, { color: color.good }]}>✓</Text>}
          />
          <FilaPermiso
            titulo={t("app_cuenta_asistentes_leer_resultados")}
            inicio={<Text style={[styles.marca, { color: color.good }]}>✓</Text>}
          />
        </Lista>

        <CabeceraGrupo>{t("app_cuenta_asistentes_puede_escribir")}</CabeceraGrupo>
        <Lista>
          <FilaPermiso
            titulo={t("app_cuenta_asistentes_borradores_titulo")}
            descripcion={t("app_cuenta_asistentes_borradores_desc")}
            final={
              <Interruptor
                valor={borradores}
                etiqueta={t("app_cuenta_asistentes_borradores_aria", { nombre })}
                deshabilitado={guardar.isPending || revocando}
                alCambiar={cambiarBorradores}
              />
            }
          />
        </Lista>
        {yo.data?.aal2 === true && !confirmado && (
          <Lista>
            <FilaPermiso
              titulo={t("app_cuenta_asistentes_confirmar_codigo")}
              descripcion={t("app_cuenta_asistentes_confirmar_codigo_desc")}
              final={
                <Boton
                  texto={t("app_cuenta_asistentes_confirmar_codigo")}
                  deshabilitado={confirmar.isPending || revocando}
                  onPress={confirmarAsistente}
                />
              }
            />
          </Lista>
        )}
        {errorPermiso && (
          <View style={styles.aviso}>
            <Mensaje texto={errorPermiso} />
          </View>
        )}

        <CabeceraGrupo>{t("app_cuenta_asistentes_no_envia_titulo")}</CabeceraGrupo>
        <Lista>
          <FilaPermiso
            titulo={t("app_cuenta_asistentes_no_envia_datos")}
            inicio={<Text style={[styles.marca, { color: color.muted }]}>✕</Text>}
          />
        </Lista>

        <EspacioGrupo>
          <View style={[styles.desconectar, { backgroundColor: color.surface }]}>
            {confirmando ? (
              <View style={styles.confirmacion}>
                <Text style={[styles.confirmacionTexto, { color: color.ink }]}>{t("app_cuenta_asistentes_confirmar_texto")}</Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={revocando}
                  onPress={ejecutarDesconexion}
                  android_ripple={ANDROID ? { color: "rgba(0,0,0,0.18)", borderless: false } : undefined}
                  style={({ pressed }) => [
                    styles.botonPeligro,
                    { backgroundColor: color.bad, opacity: revocando ? 0.55 : !ANDROID && pressed ? 0.8 : 1 },
                  ]}
                >
                  <Text numberOfLines={1} style={[styles.botonPeligroTexto, { color: tintaPeligro }]}>
                    {revocando ? t("app_cuenta_asistentes_desconectando") : t("app_cuenta_asistentes_desconectar_nombre", { nombre })}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={revocando}
                  onPress={() => setConfirmando(false)}
                  style={({ pressed }) => [styles.cancelar, !ANDROID && pressed && { opacity: 0.7 }]}
                >
                  <Text style={[styles.cancelarTexto, { color: color.accent }]}>{t("common_cancelar")}</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("app_cuenta_asistentes_desconectar_aria", { nombre })}
                disabled={revocando}
                onPress={() => {
                  setErrorRevocar(false);
                  setConfirmando(true);
                }}
                android_ripple={ANDROID ? { color: color.accentBg, borderless: false } : undefined}
                style={({ pressed }) => [styles.quita, !ANDROID && pressed && { opacity: 0.7 }]}
              >
                <Text style={[styles.quitaTexto, { color: color.bad }]}>{t("app_cuenta_asistentes_desconectar")}</Text>
              </Pressable>
            )}
          </View>
          {errorRevocar && (
            <View style={styles.error}>
              <Mensaje texto={t("app_cuenta_asistentes_error_desconectar", { nombre })} />
              <Boton secundario texto={t("account_reintentar")} onPress={ejecutarDesconexion} deshabilitado={revocando} />
            </View>
          )}
        </EspacioGrupo>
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
  quien: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 6 },
  quienTexto: { flex: 1, minWidth: 0, gap: 2 },
  nombre: { fontSize: 20, lineHeight: 25, fontWeight: "600", letterSpacing: -0.2 },
  cuando: { fontSize: 13, lineHeight: 18 },
  permiso: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, paddingVertical: 9 },
  permisoTexto: { flex: 1, minWidth: 0 },
  marca: { width: 16, flexShrink: 0, textAlign: "center", fontSize: 15, fontWeight: "700" },
  aviso: { marginTop: 8, paddingHorizontal: 16 },
  desconectar: { borderRadius: Platform.OS === "android" ? 16 : 14, overflow: "hidden" },
  quita: { width: "100%", alignItems: "center", justifyContent: "center", paddingVertical: 14 },
  quitaTexto: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  confirmacion: { padding: 14, alignItems: "center" },
  confirmacionTexto: { fontSize: 15, lineHeight: 21, textAlign: "center" },
  botonPeligro: {
    width: "100%",
    minHeight: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
    paddingHorizontal: 16,
    overflow: "hidden",
  },
  botonPeligroTexto: { fontSize: 16, lineHeight: 21, fontWeight: "600", textAlign: "center" },
  cancelar: { width: "100%", alignItems: "center", justifyContent: "center", paddingVertical: 11 },
  cancelarTexto: { fontSize: 16, lineHeight: 21, fontWeight: "600" },
  esqueleto: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, gap: 10, marginTop: 20 },
  error: { gap: 12, marginTop: 16 },
});
