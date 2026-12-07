import { ActivityIndicator } from "react-native";
import { useRouter } from "expo-router";
import { useTranslations } from "use-intl";
import { useSesion } from "@/compartido/sesion/SesionProvider";
import { useTema } from "@/compartido/tema/useTema";
import { Boton } from "@/compartido/ui/Boton";
import { PaginaDetalle } from "@/compartido/ui/PaginaDetalle";
import { Vacio } from "@/compartido/ui/Vacio";
import { useCatalogo, useMercado, useRecetaDeEstrategia, useEstrategiaPropia } from "../consultas/crear";
import { estadoDeEdicion } from "../modelo/estado";
import { Editor } from "./Editor";

/** Editar estrategia (maqueta): el mismo editor de Crear, con la receta y los datos de la estrategia cargados. */
export function PantallaEditar({ id }: { id: string }) {
  const t = useTranslations();
  const router = useRouter();
  const sesion = useSesion();
  const { color } = useTema();
  const dentro = sesion.estado === "dentro";
  const catalogo = useCatalogo();
  const mercado = useMercado(dentro);
  const estrategia = useEstrategiaPropia(id, dentro);
  const receta = useRecetaDeEstrategia(id, dentro);

  if (sesion.estado === "cargando") return <ActivityIndicator color={color.muted} style={{ flex: 1 }} />;
  if (!dentro) {
    return (
      <PaginaDetalle titulo={t("builder_edit_title")}>
        <Vacio titulo={t("app_crear_sin_sesion_t")} texto={t("app_crear_sin_sesion_d")} />
        <Boton texto={t("auth_entrar")} onPress={() => router.push("/(acceso)/entrar")} />
      </PaginaDetalle>
    );
  }

  if (catalogo.isPending || estrategia.isPending || receta.isPending || mercado.isPending) {
    return (
      <PaginaDetalle titulo={t("builder_edit_title")}>
        <ActivityIndicator color={color.muted} style={{ paddingVertical: 32 }} />
      </PaginaDetalle>
    );
  }

  if (catalogo.isError || !catalogo.data || estrategia.isError || !estrategia.data) {
    return (
      <PaginaDetalle titulo={t("builder_edit_title")}>
        <Vacio titulo={t("system_operation_failed")} />
      </PaginaDetalle>
    );
  }

  const inicial = estadoDeEdicion(catalogo.data, estrategia.data, receta.data ?? null);
  return (
    <Editor
      key={id}
      catalogo={catalogo.data}
      mercado={mercado.data ?? null}
      inicial={null}
      edicion={{ id, estado: inicial }}
    />
  );
}
