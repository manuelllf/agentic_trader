"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { get } from "@/lib/api";
import { numero } from "../../_marco/formato";
import { Celda, ChipFiltro, Chips, Esqueleto, Grupo, Progreso } from "../../_panel/ui";

type Fila = { clave: string; altas: number };
type Procedencia = { total: number; fuente: Fila[]; pagina: Fila[]; plataforma: Fila[]; idioma: Fila[] };
type GrupoOrigen = "fuente" | "pagina" | "plataforma" | "idioma";
type Periodo = "30" | "90" | "all";

/** Altas por origen en el periodo elegido: fuente, página, plataforma e idioma. */
export function OrigenLista() {
  const t = useTranslations();
  const locale = useLocale();
  const [periodo, setPeriodo] = useState<Periodo>("30");
  const [datos, setDatos] = useState<Procedencia | null>(null);
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    let activo = true;
    get<Procedencia>(`/liga/admin/panel/procedencia?dias=${periodo}`)
      .then(d => { if (activo) setDatos(d); })
      .catch(() => { if (activo) setFallo(true); });
    return () => { activo = false; };
  }, [periodo]);

  const sinDato = t("pnl_personas_sin_dato");
  const mayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
  const fuentes: Record<string, string> = {
    directo: t("pnl_personas_origen_directo"), google: t("pnl_personas_origen_google"),
    linkedin: t("pnl_personas_origen_linkedin"), x: t("pnl_personas_origen_x"),
  };
  const plataformas: Record<string, string> = {
    web: t("pnl_personas_origen_web"), ios: t("pnl_personas_origen_ios"), android: t("pnl_personas_origen_android"),
  };
  const idiomas: Record<string, string> = { es: t("pnl_personas_origen_es"), en: t("pnl_personas_origen_en") };
  const etiqueta = (grupo: GrupoOrigen, clave: string): string => {
    if (clave === "sin_dato") return mayuscula(sinDato);
    if (grupo === "fuente") return fuentes[clave] ?? clave;
    if (grupo === "plataforma") return plataformas[clave] ?? clave;
    if (grupo === "idioma") return idiomas[clave] ?? clave;
    return clave;
  };
  const filas = (grupo: GrupoOrigen, lista: Fila[]) => lista.map(f => {
    const titulo = etiqueta(grupo, f.clave);
    return (
      <Celda key={f.clave} titulo={titulo} valor={numero(f.altas, locale)}
        subtitulo={<Progreso valor={datos && datos.total > 0 ? f.altas / datos.total * 100 : 0} etiqueta={titulo} />} />
    );
  });
  const grupos: { clave: GrupoOrigen; cabecera: string }[] = [
    { clave: "fuente", cabecera: t("pnl_personas_origen_fuente_cab") },
    { clave: "pagina", cabecera: t("pnl_personas_origen_pagina_cab") },
    { clave: "plataforma", cabecera: t("pnl_personas_origen_plataforma_cab") },
    { clave: "idioma", cabecera: t("pnl_personas_origen_idioma_cab") },
  ];

  return (
    <>
      <Chips etiqueta={t("pnl_personas_origen_periodo_aria")}>
        {(["30", "90", "all"] as const).map(valor => (
          <ChipFiltro key={valor} activo={periodo === valor} onClick={() => {
            if (valor === periodo) return;
            setDatos(null); setFallo(false); setPeriodo(valor);
          }}>
            {t(valor === "30" ? "pnl_personas_origen_30d" : valor === "90" ? "pnl_personas_origen_90d" : "pnl_personas_origen_todo")}
          </ChipFiltro>
        ))}
      </Chips>
      {fallo
        ? <p className="pnl-pie-grupo" role="alert">{t("pnl_personas_origen_error")}</p>
        : datos === null
          ? <Esqueleto filas={4} etiqueta={t("admin_pnl_cargando")} />
          : datos.total === 0
            ? <p className="pnl-pie-grupo">{t("pnl_personas_origen_vacio")}</p>
            : grupos.map(g => (
              <Grupo key={g.clave} cabecera={g.cabecera}>{filas(g.clave, datos[g.clave])}</Grupo>
            ))}
    </>
  );
}
