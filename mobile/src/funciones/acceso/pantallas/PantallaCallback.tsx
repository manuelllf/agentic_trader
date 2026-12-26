import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesiones } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { HaloAmbiental } from "@/compartido/ui/HaloAmbiental";
import { useDestinoTrasEntrar } from "../consultas/acceso";
import { codigoDeAcceso } from "../modelo/retorno";

/** Vuelve del enlace del correo o de Google: canjea el código por una sesión y sigue al paso que toca. */
export function PantallaCallback() {
  const t = useTranslations();
  const router = useRouter();
  const sesiones = useSesiones();
  const { color } = useTema();
  const resolverDestino = useDestinoTrasEntrar();
  const destinoRef = useRef(resolverDestino);
  useEffect(() => {
    destinoRef.current = resolverDestino;
  });
  const navegacion = useNavigation();
  const { code, error, error_code } = useLocalSearchParams<{
    code?: string | string[];
    error?: string | string[];
    error_code?: string | string[];
  }>();
  const codigo = codigoDeAcceso(code);
  const [codigoFallido, setCodigoFallido] = useState<string | null>(null);
  // Google cancelado o denegado llega con error y sin error_code del enlace: vuelve a entrar.
  const errorGoogle = typeof error === "string" && error !== "" && !error_code;

  // Sustituye la pila entera (el arranque sembrado en frío no queda debajo del destino).
  const reemplazarTodo = useCallback(
    (ruta: string) => {
      router.dismissAll();
      router.replace(ruta as never);
    },
    [router],
  );

  useEffect(() => {
    if (errorGoogle) reemplazarTodo("/(acceso)/entrar");
  }, [errorGoogle, reemplazarTodo]);

  useEffect(() => {
    if (!codigo || errorGoogle) return;
    let activo = true;
    const irDestino = async () => {
      const niveles = await sesiones.niveles();
      if (!activo) return;
      if (niveles.siguiente === "aal2" && niveles.actual !== "aal2") {
        reemplazarTodo("/(acceso)/dos-pasos");
      } else {
        const destino = await destinoRef.current();
        if (!activo) return;
        reemplazarTodo(destino);
      }
    };
    sesiones
      .canjearCodigo(codigo)
      .then(irDestino)
      .catch(() => {
        if (!activo) return;
        // Con la pantalla de entrar debajo, el fallo es de Google: vuelve a ella y deja que enseñe su error.
        const hayEntrarDebajo = (navegacion.getState()?.routes ?? []).some(
          (r) => r.name === "(acceso)/entrar",
        );
        if (hayEntrarDebajo) reemplazarTodo("/(acceso)/entrar");
        else setCodigoFallido(codigo);
      });
    return () => {
      activo = false;
    };
  }, [codigo, errorGoogle, navegacion, reemplazarTodo, sesiones]);

  const fallo = codigoFallido !== null && codigoFallido === codigo;
  if (!fallo && (codigo || errorGoogle)) {
    return (
      <View style={[styles.centro, { backgroundColor: color.bg }]}>
        <HaloAmbiental />
        <ActivityIndicator color={color.muted} />
      </View>
    );
  }
  return (
    <View style={[styles.pagina, { backgroundColor: color.bg }]}>
      <HaloAmbiental />
      <Text style={[styles.frase, { color: color.ink2 }]}>{t("auth_enlace_invalido")}</Text>
      <Boton texto={t("auth_otro_enlace")} onPress={() => router.replace("/(acceso)/enlace")} />
    </View>
  );
}

const styles = StyleSheet.create({
  centro: { flex: 1, alignItems: "center", justifyContent: "center" },
  pagina: { flex: 1, paddingHorizontal: 24, gap: 16, justifyContent: "center" },
  frase: { fontSize: 17, lineHeight: 24, fontWeight: "500" },
});
