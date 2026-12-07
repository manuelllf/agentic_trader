import { useState } from "react";
import { StyleSheet, Text } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useTema } from "@/compartido/tema/useTema";
import { useToast } from "@/compartido/toast/ProveedorToast";
import { Boton } from "@/compartido/ui/Boton";
import { Campo } from "@/compartido/ui/Campo";
import { Mensaje } from "@/compartido/ui/Mensaje";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { PasoElegirEstrategia } from "../componentes/PasoElegirEstrategia";
import { useCrearLiga, useUnirseLiga } from "../consultas/ligas";
import { enfocarLigaPrivada } from "../modelo/navegacion";

// Letras y cifras del código de invitación: sin I, O, 0 ni 1, como en el servidor.
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LONGITUD_CODIGO = 8;

function codigoLimpio(valor: string): string {
  return valor.toUpperCase().split("").filter((c) => ALFABETO.includes(c)).join("").slice(0, LONGITUD_CODIGO);
}

/** Unirme a una liga con código: paso 1 pide el código y paso 2 elige con qué estrategia entrar. */
export function HojaUnirme() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const aviso = useToast();
  const unirse = useUnirseLiga();
  const [codigo, setCodigo] = useState("");
  const [paso, setPaso] = useState<"codigo" | "estrategia">("codigo");
  const [error, setError] = useState<string | null>(null);

  const irACrearEstrategia = () => {
    router.dismiss();
    router.navigate("/(pestanas)/crear");
  };

  if (paso === "estrategia") {
    return (
      <PaginaDetalle hoja titulo={t("app_liga_privadas_elegir_t")}>
        <PasoElegirEstrategia
          cargandoEnvio={unirse.isPending}
          error={error}
          alCrearEstrategia={irACrearEstrategia}
          alConfirmar={(estrategiaId, nombreEst) => {
            setError(null);
            unirse.mutate(
              { codigo, estrategia_id: estrategiaId },
              {
                onSuccess: (liga) => {
                  enfocarLigaPrivada(liga.id);
                  aviso.mostrar({ texto: t("app_liga_privadas_entras_con", { estrategia: nombreEst }) });
                  router.dismiss();
                },
                onError: (e) => setError(e.message),
              },
            );
          }}
        />
      </PaginaDetalle>
    );
  }

  return (
    <PaginaDetalle hoja titulo={t("app_liga_privadas_unirme_t")}>
      <Campo
        value={codigo}
        onChangeText={(v) => { setCodigo(codigoLimpio(v)); setError(null); }}
        maxLength={LONGITUD_CODIGO}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder={t("app_liga_privadas_unirme_ph")}
        accessibilityLabel={t("app_liga_privadas_unirme_ph")}
        style={styles.campoCodigo}
      />
      <Text style={[styles.nota, { color: color.muted }]}>{t("app_liga_privadas_unirme_d")}</Text>
      {error && <Mensaje texto={error} />}
      <Boton
        texto={t("app_liga_privadas_unirme_si")}
        deshabilitado={codigo.length !== LONGITUD_CODIGO}
        onPress={() => {
          setError(null);
          setPaso("estrategia");
        }}
      />
    </PaginaDetalle>
  );
}

/** Crear liga privada: paso 1 pide el nombre y paso 2 elige con qué estrategia entrar. */
export function HojaCrearLiga() {
  const t = useTranslations();
  const router = useRouter();
  const { color } = useTema();
  const aviso = useToast();
  const crear = useCrearLiga();
  const [nombre, setNombre] = useState("");
  const [paso, setPaso] = useState<"nombre" | "estrategia">("nombre");
  const [error, setError] = useState<string | null>(null);

  const limpio = nombre.trim();
  const irACrearEstrategia = () => {
    router.dismiss();
    router.navigate("/(pestanas)/crear");
  };

  if (paso === "estrategia") {
    return (
      <PaginaDetalle hoja titulo={t("app_liga_privadas_elegir_t")}>
        <PasoElegirEstrategia
          nombreLiga={limpio}
          cargandoEnvio={crear.isPending}
          error={error}
          alCrearEstrategia={irACrearEstrategia}
          alConfirmar={(estrategiaId, nombreEst) => {
            setError(null);
            crear.mutate(
              { nombre: limpio, estrategia_id: estrategiaId },
              {
                onSuccess: (liga) => {
                  enfocarLigaPrivada(liga.id);
                  aviso.mostrar({ texto: t("app_liga_privadas_entras_con", { estrategia: nombreEst }) });
                  router.dismiss();
                },
                onError: (e) => setError(e.message),
              },
            );
          }}
        />
      </PaginaDetalle>
    );
  }

  return (
    <PaginaDetalle hoja titulo={t("app_liga_privadas_crear_t")}>
      <Campo
        value={nombre}
        onChangeText={(v) => { setNombre(v); setError(null); }}
        maxLength={40}
        autoCorrect={false}
        placeholder={t("app_liga_privadas_crear_ph")}
        accessibilityLabel={t("app_privadas_crear_nombre")}
      />
      <Text style={[styles.nota, { color: color.muted }]}>{t("app_liga_privadas_crear_d")}</Text>
      {error && <Mensaje texto={error} />}
      <Boton
        texto={t("app_liga_privadas_crear_si")}
        deshabilitado={!limpio}
        onPress={() => {
          setError(null);
          setPaso("estrategia");
        }}
      />
    </PaginaDetalle>
  );
}

const styles = StyleSheet.create({
  campoCodigo: { letterSpacing: 1.7 },
  nota: { fontSize: 13, lineHeight: 18, marginTop: -8, paddingHorizontal: 2 },
});
