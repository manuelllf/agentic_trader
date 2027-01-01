"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { miVentana, verEstrategia, type Estrategia, type Ventana } from "@/lib/liga/api";
import { useCache, useCacheLectura } from "@/lib/liga/cache";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { BarraPestanas, CabeceraApp, ProximaCartera, VentanaCambios } from "../_ui";
import { tinteEscudo } from "../_ui/HaloAmbiental";
import { useLuzEscudo } from "../_ui/useLuzEscudo";
import { ventanaConEdicion } from "./cargaEdicion";
import { EditorEstrategia } from "./EditorEstrategia";
import { EsqueletoEdicion } from "./EsqueletoEdicion";

/** Mientras se forma solo se muestra el aviso; durante la ventana de cambios conviven el editor
 * completo y los cambios rápidos; fuera de la ventana se muestra el editor con la próxima cartera. */
export function EditorOVentana({ estrategiaId }: { estrategiaId: string }) {
  const t = useTranslations();
  const { estado } = useSesionRequerida(`/crear/${estrategiaId}`);
  const abierta = useRef(false);
  const { datos, refrescar } = useCache<Ventana[] | string>(
    estado === "dentro" ? "ventana" : null,
    (senal) => (abierta.current ? miVentana(senal) : ventanaConEdicion(estrategiaId)),
  );
  // Tras cambiar una empresa la ventana se vuelve a pedir: mientras, vale la última y el editor no se desmonta.
  const [ultima, setUltima] = useState(datos);
  if (datos !== undefined && datos !== ultima) setUltima(datos);
  useEffect(() => { if (datos !== undefined) abierta.current = true; }, [datos]);
  const ventanas = datos ?? ultima;
  const ventana = Array.isArray(ventanas) ? ventanas.find((v) => v.estrategia_id === estrategiaId) : undefined;
  const { datos: estrategia } = useCache<Estrategia | string>(
    ventana && ventana.fase !== "siguiente" ? `estrategia:${estrategiaId}` : null, () => verEstrategia(estrategiaId),
  );

  const mias = useCacheLectura<Estrategia[] | string>("mis-estrategias");
  const conocida = Array.isArray(mias) ? mias.find((e) => e.id === estrategiaId) : undefined;
  const color = conocida ? tinteEscudo({ ...conocida.escudo, color2: conocida.escudo.color2 ?? conocida.escudo.color1 }) : null;
  useLuzEscudo(color);

  if (estado === "cargando" || (estado === "dentro" && ventanas === undefined)) return <EsqueletoEdicion conColor={color !== null} />;
  const nombre = typeof estrategia === "object" && estrategia ? estrategia.nombre : "";
  if (ventana?.fase === "formando") {
    return (
      <main className="scroll">
        <CabeceraApp titulo={nombre || t("builder_metadata_edit")} />
        <VentanaCambios ventana={ventana} nombre={nombre} alCerrarse={refrescar} />
        <BarraPestanas />
      </main>
    );
  }
  if (ventana?.fase === "cambios") {
    return (
      <EditorEstrategia estrategiaIdInicial={estrategiaId} colorConocido={color !== null}
        quitadasFuera={ventana.quitadas.map((q) => q.ticker)}
        antes={<VentanaCambios ventana={ventana} nombre={nombre} alCerrarse={refrescar} />} />
    );
  }
  return (
    <EditorEstrategia estrategiaIdInicial={estrategiaId} colorConocido={color !== null}
      quitadasFuera={ventana?.quitadas.map((q) => q.ticker)}
      antes={ventana?.proxima?.length ? <ProximaCartera ventana={ventana} /> : undefined} />
  );
}
