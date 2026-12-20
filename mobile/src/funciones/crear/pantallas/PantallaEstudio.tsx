import { useState } from "react";
import { ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaNivel } from "@/compartido/ui/PaginaNivel";
import { Vacio } from "@/compartido/ui/Vacio";
import { useBorrador, useCatalogo, useMercado, useTieneEstrategias } from "../consultas/crear";
import { consumirEntradaEstudio } from "../modelo/puente";
import { Editor } from "./Editor";

/** Ruta /estudio a pantalla completa (sin barra de pestañas) para crear una estrategia. */
export function PantallaEstudio() {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const { color } = useTema();
  const dentro = sesion.estado === "dentro";

  const [entrada] = useState(() => consumirEntradaEstudio());
  const catalogo = useCatalogo();
  const mercado = useMercado(dentro);
  const borrador = useBorrador(dentro);
  const tieneEstrategias = useTieneEstrategias(dentro);

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;

  if (!dentro) {
    return (
      <PaginaNivel titulo={t("builder_new_title")}>
        <Vacio titulo={t("app_crear_sin_sesion_t")} texto={t("app_crear_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </PaginaNivel>
    );
  }

  if (catalogo.isPending || borrador.isPending || tieneEstrategias.isPending) {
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
      catalogo={catalogo.data}
      mercado={mercado.data ?? null}
      inicial={borrador.data ?? null}
      entrada={entrada}
      guiaActiva={tieneEstrategias.data === false}
    />
  );
}
