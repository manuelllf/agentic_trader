import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, AppState, Linking, StyleSheet, Switch, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { useYo } from "@/compartido/liga/datos";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { notificaciones } from "@/compartido/avisos/puerto";
import { Boton } from "@/compartido/ui/Boton";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { hapticaExito } from "@/compartido/ui/haptica";
import { SIN_TOKEN, useActivarDispositivo, useCorreoAvisos, useQuitarDispositivo } from "@/compartido/liga/avisos";
import { useCambiarResumen, useProbarAvisos, useResumenAvisos } from "../consultas/avisos";
import { limpiaBloqueo } from "../modelo/cuenta";
import { CampoCuenta, MarcoCuenta } from "./Marco";

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Marca pequeña que aparece junto al interruptor guardado; sin rebote si hay movimiento reducido. */
function MarcaHecha({ visible }: { visible: boolean }) {
  const { color } = useTema();
  const [progreso] = useState(() => new Animated.Value(0));
  const [reducido, setReducido] = useState(false);
  useEffect(() => {
    let vivo = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (vivo) setReducido(v); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  useEffect(() => {
    if (!visible) {
      progreso.setValue(0);
      return;
    }
    if (reducido) {
      progreso.setValue(1);
      return;
    }
    Animated.spring(progreso, { toValue: 1, useNativeDriver: true }).start();
  }, [visible, reducido, progreso]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.marca,
        { opacity: progreso, transform: [{ scale: progreso.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] },
      ]}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24">
        <Path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke={color.accent} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  );
}

/** Avisos (R34): tres filas con interruptor sobre el fondo, campo de correo y botón de prueba. */
export function PantallaAvisosCuenta() {
  const t = useTranslations();
  const aviso = useToast();
  const { color } = useTema();
  const dentro = useSesion().estado === "dentro";
  const yo = useYo(dentro);
  const resumen = useResumenAvisos(dentro);
  const cambiarResumen = useCambiarResumen();
  const correo = useCorreoAvisos();
  const probar = useProbarAvisos();
  const activar = useActivarDispositivo();
  const quitar = useQuitarDispositivo();
  const [dispositivo, setDispositivo] = usePreferencia<"activo" | "apagado">("avisos.dispositivo", "apagado", ["activo", "apagado"]);
  const [error, setError] = useState<string | null>(null);
  const [bloqueado, setBloqueado] = useState(false);
  const [direccion, setDireccion] = useState<string | null>(null);
  // Marca breve junto al interruptor que acaba de guardar, como en la maqueta.
  const [hecho, setHecho] = useState<string | null>(null);
  useEffect(() => {
    if (!hecho) return;
    const id = setTimeout(() => setHecho(null), 1400);
    return () => clearTimeout(id);
  }, [hecho]);
  const marcarHecho = (clave: string) => {
    hapticaExito();
    setHecho(clave);
  };

  const activo = dispositivo === "activo";
  const ocupado = activar.isPending || quitar.isPending;
  const correoActivo = !!yo.data?.avisos_correo;
  const correoGuardado = yo.data?.correo_avisos ?? "";
  const valorDireccion = direccion ?? correoGuardado;

  // Si el permiso se revoca con el interruptor encendido, se avisa y se ofrece abrir los ajustes.
  // La escucha sigue aunque el interruptor se apague: al volver de ajustes el bloqueo se limpia.
  useEffect(() => {
    if (!dentro) return;
    let vivo = true;
    const comprobar = () => {
      void notificaciones()
        .permiso()
        .then((p) => {
          if (!vivo) return;
          setBloqueado((prev) => limpiaBloqueo(p, prev));
          if (p === "concedido") {
            setError((prev) => (prev === t("app_cuenta_avisos_bloqueados") ? null : prev));
          } else if (activo && p === "denegado") {
            setBloqueado(true);
            setError(t("app_cuenta_avisos_bloqueados"));
            setDispositivo("apagado");
          } else if (activo) {
            setDispositivo("apagado");
          }
        })
        .catch(() => {});
    };
    comprobar();
    const sub = AppState.addEventListener("change", (estado) => {
      if (estado === "active") comprobar();
    });
    return () => {
      vivo = false;
      sub.remove();
    };
  }, [dentro, activo, setDispositivo, t]);

  const alternarDispositivo = async (encender: boolean) => {
    setError(null);
    setBloqueado(false);
    if (!encender) {
      const token = await notificaciones().tokenEnvio();
      if (token) quitar.mutate(token, { onSuccess: () => setDispositivo("apagado"), onError: () => setError(t("account_avisos_error")) });
      else setDispositivo("apagado");
      return;
    }
    activar.mutate(undefined, {
      onSuccess: (permiso) => {
        if (permiso === "concedido") setDispositivo("activo");
        else if (permiso === "denegado") {
          setBloqueado(true);
          setError(t("app_cuenta_avisos_bloqueados"));
        } else setError(t("account_avisos_error"));
      },
      onError: (e) => setError(e.message === SIN_TOKEN ? t("app_avisos_sin_configurar") : t("account_avisos_error")),
    });
  };

  const alternarCorreo = (encender: boolean) => {
    setError(null);
    correo.mutate(
      { activo: encender, correo: valorDireccion.trim() || null },
      { onSuccess: () => marcarHecho("correo"), onError: () => setError(t("account_avisos_error")) },
    );
  };

  const guardarDireccion = () => {
    const limpia = valorDireccion.trim();
    if (limpia && !CORREO.test(limpia)) {
      setError(t("account_avisos_correo_invalido"));
      return;
    }
    if (limpia === correoGuardado) return;
    setError(null);
    correo.mutate(
      { activo: correoActivo, correo: limpia || null },
      {
        onSuccess: () => {
          setDireccion(null);
          marcarHecho("correo");
          aviso.mostrar({ texto: t("account_avisos_guardado") });
        },
        onError: () => setError(t("account_avisos_error")),
      },
    );
  };

  const alternarResumen = (encender: boolean) => {
    setError(null);
    cambiarResumen.mutate(encender, {
      onSuccess: () => marcarHecho("resumen"),
      onError: () => setError(t("avisos_resumen_error")),
    });
  };

  const lanzarPrueba = () => {
    setError(null);
    probar.mutate(undefined, {
      onSuccess: (r) => aviso.mostrar({ texto: t("app_avisos_probar_ok", { ok: r.ok, total: r.dispositivos }) }),
      onError: () => setError(t("avisos_probar_error")),
    });
  };

  const filas = [
    {
      clave: "push",
      titulo: t("account_avisos_push"),
      desc: t("app_cuenta_avisos_push_desc"),
      valor: activo,
      deshabilitado: ocupado || !dentro,
      alCambiar: (v: boolean) => void alternarDispositivo(v),
    },
    {
      clave: "correo",
      titulo: t("account_avisos_por_correo"),
      desc: t("app_cuenta_avisos_correo_desc"),
      valor: correoActivo,
      deshabilitado: correo.isPending || !dentro,
      alCambiar: alternarCorreo,
    },
    {
      clave: "resumen",
      titulo: t("account_avisos_resumen"),
      desc: t("app_cuenta_avisos_resumen_desc"),
      valor: resumen.data?.resumen_correo ?? true,
      deshabilitado: cambiarResumen.isPending || !dentro || resumen.isPending,
      alCambiar: alternarResumen,
    },
  ];

  return (
    <MarcoCuenta titulo={t("account_avisos")}>
      <View>
        {filas.map((f, i) => (
          <View
            key={f.clave}
            style={[styles.fila, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line }]}
          >
            <View style={styles.filaTexto}>
              <Text style={[styles.filaTitulo, { color: color.ink }]}>{f.titulo}</Text>
              <Text style={[styles.filaDesc, { color: color.muted }]}>{f.desc}</Text>
            </View>
            <MarcaHecha visible={hecho === f.clave} />
            <Switch
              value={f.valor}
              disabled={f.deshabilitado}
              onValueChange={f.alCambiar}
              trackColor={{ false: color.line2, true: color.btn }}
              thumbColor="#FFFFFF"
              accessibilityLabel={f.titulo}
            />
          </View>
        ))}
      </View>

      <View style={styles.correoBloque}>
        <Text style={[styles.etiqueta, { color: color.muted }]}>{t("account_avisos_enviar_a")}</Text>
        <CampoCuenta
          value={valorDireccion}
          onChangeText={(v) => {
            setDireccion(v);
            setError(null);
          }}
          onEndEditing={guardarDireccion}
          onSubmitEditing={guardarDireccion}
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="done"
          placeholder={t("app_cuenta_avisos_correo_ph")}
          accessibilityLabel={t("account_avisos_enviar_a")}
        />
      </View>

      <Mensaje texto={error} />

      {bloqueado ? (
        <Boton neutro texto={t("app_cuenta_avisos_abrir_ajustes")} onPress={() => void Linking.openSettings()} />
      ) : null}

      <Boton
        neutro
        texto={probar.isPending ? t("account_avisos_probando") : t("account_avisos_probar")}
        onPress={lanzarPrueba}
        deshabilitado={probar.isPending || !dentro}
      />
    </MarcoCuenta>
  );
}

const styles = StyleSheet.create({
  fila: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 10 },
  filaTexto: { flex: 1, minWidth: 0, gap: 2 },
  filaTitulo: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  marca: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  filaDesc: { fontSize: 15, lineHeight: 20 },
  correoBloque: { gap: 6, marginTop: 2 },
  etiqueta: { fontSize: 15, lineHeight: 20 },
});
