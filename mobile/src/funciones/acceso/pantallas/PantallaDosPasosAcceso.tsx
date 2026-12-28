import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useLocale, useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import type { FactorTotp } from "@/compartido/plataforma/puertos";
import { etiquetaMetodo, fechaLarga, subMetodo } from "@/compartido/sesion/metodos";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { ErrorApi } from "@/compartido/api/Api";
import { destinoTrasAal2 } from "@/compartido/liga/completar";
import { useDestinoTrasEntrar, useSolicitarRecuperacion, useVerificarAcceso } from "../consultas/acceso";
import { CampoAcceso } from "./PiezasAcceso";

const LONGITUD_CODIGO = 6;

type FaseRecuperacion =
  | { tipo: "enviada"; listaEn: string }
  | { tipo: "pendiente"; listaEn: string }
  | { tipo: "admin" };

/** Código de dos pasos al entrar: método elegido, código de 6 cifras y «He perdido el móvil». */
export function PantallaDosPasosAcceso() {
  const t = useTranslations();
  const idioma = useLocale() === "en" ? "en" : "es";
  const router = useRouter();
  const { color } = useTema();
  const sesiones = useSesiones();
  const [metodos, setMetodos] = useState<FactorTotp[]>([]);
  const [metodoElegido, setMetodoElegido] = useState(0);
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fase, setFase] = useState<FaseRecuperacion | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  const resolverDestino = useDestinoTrasEntrar();
  const solicitar = useSolicitarRecuperacion();
  const verificar = useVerificarAcceso(metodos[metodoElegido]?.id);

  useEffect(() => {
    let vivo = true;
    void sesiones.factoresTotp()
      .then((factores) => {
        if (vivo) setMetodos(factores.filter((f) => f.verificado));
      })
      .catch(() => undefined);
    return () => { vivo = false; };
  }, [sesiones]);

  // Sin el segundo factor no hay puerta a la cuenta, pero sí salida: cerrar la sesión
  // (también tras reiniciar la app, con la sesión aal1 guardada) y volver a entrar.
  const salir = async () => {
    if (saliendo) return;
    setSaliendo(true);
    try {
      await sesiones.cerrar();
    } catch {
      // La sesión sigue en el dispositivo: se avisa, no se navega y se puede reintentar.
      setError(t("system_operation_failed"));
      setSaliendo(false);
      return;
    }
    router.replace("/(acceso)/entrar");
  };

  const enviar = () => {
    if (codigo.length !== LONGITUD_CODIGO || verificar.isPending) return;
    setError(null);
    verificar.mutate(codigo, {
      onSuccess: () => {
        // E4: si la puerta mandó aquí desde una pantalla, se vuelve a ella; si no, el
        // destino habitual de entrar (crear si no hay estrategias, liga si las hay).
        const guardado = destinoTrasAal2();
        if (guardado) {
          router.replace(guardado as never);
          return;
        }
        void resolverDestino().then((destino) => router.replace(destino));
      },
      onError: (fallo) => {
        setCodigo("");
        setError(fallo instanceof ErrorApi ? t("app_error_generico") : t("account_codigo_invalido"));
      },
    });
  };

  const perdido = () => {
    if (verificar.isPending || solicitar.isPending) return;
    setError(null);
    solicitar.mutate(idioma, {
      onSuccess: (r) => {
        if (r.estado === "ok") setFase({ tipo: "enviada", listaEn: r.listaEn ?? "" });
        else if (r.estado === "pendiente") setFase({ tipo: "pendiente", listaEn: r.listaEn });
        else if (r.estado === "admin") setFase({ tipo: "admin" });
        else setError(r.mensaje || t("auth_recuperacion_error"));
      },
      onError: () => setError(t("auth_recuperacion_error")),
    });
  };

  if (fase) {
    return (
      <PaginaDetalle titulo={t("account_titulo_verificacion")}>
        <View style={styles.bloque}>
          {fase.tipo === "enviada" ? (
            <Text style={[styles.nota, { color: color.muted }]}>
              {t("auth_recuperacion_en_curso", { fecha: fechaLarga(fase.listaEn, idioma) })}
            </Text>
          ) : fase.tipo === "pendiente" ? (
            <Text accessibilityRole="text" style={[styles.aviso, { color: color.ink }]}>
              {t("auth_recuperacion_pendiente", { fecha: fechaLarga(fase.listaEn, idioma) })}
            </Text>
          ) : (
            <Mensaje texto={t("auth_recuperacion_admin")} />
          )}
          <Boton
            texto={t("auth_entendido")}
            onPress={() => { setFase(null); setError(null); }}
          />
        </View>
      </PaginaDetalle>
    );
  }

  return (
    <PaginaDetalle titulo={t("account_titulo_verificacion")}>
      <View style={styles.bloque}>
        <Text accessibilityRole="header" style={[styles.h2, { color: color.ink }]}>
          {t("account_verif_codigo_cab")}
        </Text>
        <Text style={[styles.nota, { color: color.muted }]}>{t("auth_codigo_instrucciones")}</Text>
        {metodos.length > 1 && (
          <View accessibilityRole="radiogroup" accessibilityLabel={t("auth_metodo_grupo")} style={styles.metodos}>
            {metodos.map((metodo, i) => {
              const activa = metodoElegido === i;
              return (
                <Pressable
                  key={metodo.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: activa }}
                  accessibilityLabel={etiquetaMetodo(metodo, i, t)}
                  disabled={verificar.isPending || solicitar.isPending}
                  onPress={() => setMetodoElegido(i)}
                  style={({ pressed }) => [styles.opcion, pressed && { opacity: 0.65 }]}
                >
                  <View
                    style={[
                      styles.punto,
                      { borderColor: activa ? color.accent : color.muted },
                      activa && { backgroundColor: color.accent },
                    ]}
                  />
                  <View style={styles.opcionTexto}>
                    <Text style={[styles.opcionNombre, { color: color.ink }]}>
                      {etiquetaMetodo(metodo, i, t)}
                    </Text>
                    {!!subMetodo(metodo, t, idioma) && (
                      <Text style={[styles.nota, { color: color.muted }]}>{subMetodo(metodo, t, idioma)}</Text>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
        <CampoAcceso
          value={codigo}
          onChangeText={(v) => {
            setCodigo(v.replace(/\D/g, "").slice(0, LONGITUD_CODIGO));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={LONGITUD_CODIGO}
          textContentType="oneTimeCode"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={enviar}
          accessibilityLabel={t("account_verif_codigo_cab")}
          style={styles.campo}
        />
        <Mensaje texto={error} />
        <Boton
          texto={verificar.isPending ? t("account_comprobando") : t("account_verificar")}
          onPress={enviar}
          deshabilitado={codigo.length !== LONGITUD_CODIGO || verificar.isPending}
        />
        <Boton
          secundario
          texto={t("account_salir")}
          onPress={salir}
          deshabilitado={saliendo || verificar.isPending}
        />
        <Pressable
          accessibilityRole="button"
          disabled={verificar.isPending || solicitar.isPending}
          onPress={perdido}
          style={({ pressed }) => [styles.perdido, pressed && { opacity: 0.65 }]}
        >
          <Text style={[styles.perdidoTexto, { color: color.accent }]}>{t("auth_perdi_movil")}</Text>
        </Pressable>
        <Text style={[styles.nota, { color: color.muted }]}>{t("auth_codigo_cambia")}</Text>
      </View>
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  bloque: { gap: 12 },
  h2: { fontSize: 20, lineHeight: 25, fontWeight: "700", letterSpacing: -0.2 },
  campo: { fontSize: 24, letterSpacing: 7, textAlign: "center", fontVariant: ["tabular-nums"] },
  nota: { fontSize: 14, lineHeight: 20 },
  aviso: { fontSize: 15, lineHeight: 21 },
  metodos: { gap: 4 },
  opcion: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingVertical: 6 },
  punto: { width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
  opcionTexto: { flex: 1, gap: 2 },
  opcionNombre: { fontSize: 15, fontWeight: "600" },
  perdido: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  perdidoTexto: { fontSize: 15, fontWeight: "600" },
});
