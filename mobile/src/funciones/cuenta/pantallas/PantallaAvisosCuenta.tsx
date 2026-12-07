import { useEffect, useState } from "react";
import { Switch, Text, TextInput, View } from "react-native";
import { useTranslations } from "use-intl";
import { useYo } from "@/compartido/liga/datos";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { usePreferencia } from "@/compartido/preferencias/Preferencias";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { notificaciones } from "@/compartido/avisos/puerto";
import { Fila } from "@/compartido/ui/Fila";
import { Lista } from "@/compartido/ui/Lista";
import { useCambiarResumen, useCorreoAvisos, useProbarAvisos, useResumenAvisos } from "../consultas/avisos";
import { SIN_TOKEN, useActivarDispositivo, useQuitarDispositivo } from "@/compartido/liga/avisos";
import { MarcoCuenta, Pie } from "./Marco";

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Avisos (pantalla 44): push en este dispositivo, correo, el resumen del sábado y una prueba. */
export function PantallaAvisosCuenta() {
  const t = useTranslations();
  const aviso = useToast();
  const { color, medidas } = useTema();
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
  const [direccion, setDireccion] = useState<string | null>(null);
  const [resultado, setResultado] = useState<string | null>(null);

  const activo = dispositivo === "activo";
  const ocupado = activar.isPending || quitar.isPending;
  const correoActivo = !!yo.data?.avisos_correo;
  const correoGuardado = yo.data?.correo_avisos ?? "";
  const valorDireccion = direccion ?? correoGuardado;

  // Si el sistema ya no deja avisar, el interruptor vuelve a apagado.
  useEffect(() => {
    if (!dentro || !activo) return;
    void notificaciones().permiso().then((p) => { if (p !== "concedido") setDispositivo("apagado"); });
  }, [dentro, activo, setDispositivo]);

  const alternarDispositivo = async (encender: boolean) => {
    setError(null);
    if (!encender) {
      const token = await notificaciones().tokenEnvio();
      if (token) quitar.mutate(token, { onSuccess: () => setDispositivo("apagado"), onError: () => setError(t("account_avisos_error")) });
      else setDispositivo("apagado");
      return;
    }
    activar.mutate(undefined, {
      onSuccess: (permiso) => {
        if (permiso === "concedido") setDispositivo("activo");
        else setError(t(permiso === "denegado" ? "account_avisos_bloqueados" : "account_avisos_error"));
      },
      onError: (e) => setError(e.message === SIN_TOKEN ? t("app_avisos_sin_configurar") : t("account_avisos_error")),
    });
  };

  const alternarCorreo = (encender: boolean) => {
    setError(null);
    correo.mutate({ activo: encender, correo: valorDireccion.trim() || null }, { onError: () => setError(t("account_avisos_error")) });
  };

  const guardarDireccion = () => {
    const limpia = valorDireccion.trim();
    if (limpia && !CORREO.test(limpia)) { setError(t("account_avisos_correo_invalido")); return; }
    if (limpia === correoGuardado) return;
    setError(null);
    correo.mutate({ activo: correoActivo, correo: limpia || null }, {
      onSuccess: () => { setDireccion(null); aviso.mostrar({ texto: t("account_avisos_guardado") }); },
      onError: () => setError(t("account_avisos_error")),
    });
  };

  const alternarResumen = (encender: boolean) => {
    setError(null);
    cambiarResumen.mutate(encender, { onError: () => setError(t("avisos_resumen_error")) });
  };

  const lanzarPrueba = () => {
    setResultado(null);
    probar.mutate(undefined, {
      onSuccess: (r) => setResultado(t("app_avisos_probar_ok", { ok: r.ok, total: r.dispositivos })),
      onError: () => setError(t("avisos_probar_error")),
    });
  };

  const tinta = { color: color.muted, fontSize: 13, fontWeight: "600" as const, paddingHorizontal: 4 };
  return (
    <MarcoCuenta titulo={t("account_avisos")}>
      <Text style={tinta}>{t("account_avisos_grupo_dispositivo")}</Text>
      <Lista>
        <Fila
          titulo={t("account_avisos_push")}
          final={
            <Switch
              value={activo}
              disabled={ocupado || !dentro}
              onValueChange={(v) => void alternarDispositivo(v)}
              trackColor={{ false: color.line, true: color.accent }}
              accessibilityLabel={t("account_avisos_push")}
            />
          }
        />
        {activo ? (
          <Fila
            titulo={probar.isPending ? t("account_avisos_probando") : t("account_avisos_probar")}
            tinta={color.accent}
            alPulsar={probar.isPending || !dentro ? undefined : lanzarPrueba}
          />
        ) : null}
      </Lista>
      <Pie>{t("account_avisos_push_pie")}</Pie>

      <Text style={tinta}>{t("account_avisos_grupo_correo")}</Text>
      <Lista>
        <Fila
          titulo={t("account_avisos_por_correo")}
          final={
            <Switch
              value={correoActivo}
              disabled={correo.isPending || !dentro}
              onValueChange={alternarCorreo}
              trackColor={{ false: color.line, true: color.accent }}
              accessibilityLabel={t("account_avisos_por_correo")}
            />
          }
        />
        {correoActivo ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, minHeight: 48 }}>
            <Text style={{ color: color.ink, fontSize: medidas.controlFont }}>{t("account_avisos_enviar_a")}</Text>
            <TextInput
              value={valorDireccion}
              onChangeText={(v) => { setDireccion(v); setError(null); }}
              onEndEditing={guardarDireccion}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              placeholder={t("account_avisos_enviar_a_ayuda")}
              placeholderTextColor={color.muted}
              accessibilityLabel={t("account_avisos_enviar_a")}
              style={{ flex: 1, textAlign: "right", color: color.ink, fontSize: medidas.controlFont, paddingVertical: 10 }}
            />
          </View>
        ) : null}
      </Lista>

      <View style={{ marginTop: 28 }}>
        <Lista>
        <Fila
          titulo={t("account_avisos_resumen")}
          final={
            <Switch
              value={resumen.data?.resumen_correo ?? true}
              disabled={cambiarResumen.isPending || !dentro || resumen.isPending}
              onValueChange={alternarResumen}
              trackColor={{ false: color.line, true: color.accent }}
              accessibilityLabel={t("account_avisos_resumen")}
            />
          }
        />
      </Lista>
      </View>
      <Pie>{t("account_avisos_resumen_pie")}</Pie>

      {resultado ? <Pie>{resultado}</Pie> : null}
      {error ? <Pie mal>{error}</Pie> : null}
    </MarcoCuenta>
  );
}
