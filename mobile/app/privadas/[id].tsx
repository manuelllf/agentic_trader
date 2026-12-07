import { Redirect, useLocalSearchParams } from "expo-router";

/** Enlace profundo `/privadas/[id]`: abre la pestaña Privadas enfocada en esa liga. */
export default function LigaPrivada() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: "/(pestanas)/privadas", params: { ligaId: id } }} />;
}
