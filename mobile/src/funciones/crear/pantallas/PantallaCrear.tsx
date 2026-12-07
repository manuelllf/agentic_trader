import { useState } from "react";
import { ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Vacio } from "@/compartido/ui/Vacio";
import { useBorrador, useCatalogo, useMercado } from "../consultas/crear";
import { Editor } from "./Editor";

/** Crear (pantalla 32 a 37): el editor de estrategias por pasos. Sin sesión se pide entrar. */
export function PantallaCrear() {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const { color } = useTema();
  const dentro = sesion.estado === "dentro";
  const catalogo = useCatalogo();
  const mercado = useMercado(dentro);
  const borrador = useBorrador(dentro);
  // Al apuntarse una estrategia el editor se vuelve a montar vacío, sin el borrador que ya se convirtió.
  const [version, setVersion] = useState(0);

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;

  if (!dentro) {
    return (
      <PaginaNivel titulo={t("builder_new_title")}>
        <Vacio titulo={t("app_crear_sin_sesion_t")} texto={t("app_crear_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </PaginaNivel>
    );
  }

  if (catalogo.isPending || borrador.isPending || mercado.isPending) {
    return (
      <PaginaNivel titulo={t("builder_new_title")}>
        <ActivityIndicator color={color.muted} style={{ paddingVertical: 32 }} />
      </PaginaNivel>
    );
  }

  if (catalogo.isError || !catalogo.data) {
    return (
      <PaginaNivel titulo={t("builder_new_title")}>
        <Vacio titulo={t("builder_catalog_error")} />
        <Boton texto={t("builder_retry")} onPress={() => catalogo.refetch()} />
      </PaginaNivel>
    );
  }

  return (
    <Editor
      key={version}
      catalogo={catalogo.data}
      mercado={mercado.data ?? null}
      inicial={version === 0 ? (borrador.data ?? null) : null}
      alTerminar={() => setVersion((v) => v + 1)}
    />
  );
}

