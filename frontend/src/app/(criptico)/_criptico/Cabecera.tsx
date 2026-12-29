"use client";

import Link from "next/link";
import type { Ref } from "react";
import type { Idioma, Traducir } from "@/lib/criptico/tipos";
import { rutaArchivo } from "./textos";

// Archivo y «cómo se lee», iguales en el juego y en el archivo. La marca, el menú y el idioma son los de todo el sitio.
export default function Cabecera({ idioma, t, actual, alAyuda, refAyuda }: {
  idioma: Idioma; t: Traducir; actual: "juego" | "archivo";
  alAyuda: () => void; refAyuda?: Ref<HTMLButtonElement>;
}) {
  return <div className="cr-cab">
    <nav>
      <Link prefetch={false} className="cr-icono" href={rutaArchivo(idioma)} aria-label={t("cr_archivo_titulo")}
        aria-current={actual === "archivo" ? "page" : undefined}>▤</Link>
      <button type="button" ref={refAyuda} className="cr-icono" onClick={alAyuda} aria-label={t("cr_leer")}>?</button>
    </nav>
  </div>;
}
