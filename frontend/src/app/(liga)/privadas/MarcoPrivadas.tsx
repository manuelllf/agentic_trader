"use client";

import Link from "@/components/Enlace";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { misLigas, type LigaResumen } from "@/lib/liga/api";
import { useCache } from "@/lib/liga/cache";
import { Campana } from "../_avisos/Campana";
import { BarraPestanas, ErrorLiga } from "../_ui";
import { useMediaResuelta } from "../_ui/useMedia";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { HojaCrear, HojaUnirse } from "./Hojas";
import { PrivadasProvider, type EstadoPrivadas } from "./PrivadasContext";
import "../liga/ranking.css";
import "./privadas.css";

function EsqueletoLigas({ filas = 4 }: { filas?: number }) {
  const t = useTranslations();
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{t("common_cargando")}</span>
      <div className="pv-grupo-lista" aria-hidden="true">
        {Array.from({ length: filas }, (_, i) => (
          <div key={i} className="pv-fila">
            <span className="esqueleto-bloque" style={{ width: 38, height: 38, borderRadius: 10 }} />
            <span className="pv-fila-t" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="esqueleto-bloque" style={{ width: `${64 - i * 8}%`, height: 14 }} />
              <span className="esqueleto-bloque" style={{ width: "36%", height: 12 }} />
            </span>
            <span className="esqueleto-bloque" style={{ width: 26, height: 18 }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Fila de la lista maestra en escritorio: inicial, nombre, personas y puesto semanal. */
function FilaMaestro({ liga, activa }: { liga: LigaResumen; activa: boolean }) {
  const t = useTranslations();
  return (
    <Link
      href={`/privadas/${liga.id}`}
      className={`pv-fila${activa ? " activa" : ""}`}
      aria-current={activa ? "page" : undefined}
    >
      <span className="pv-inicial" aria-hidden="true">
        {liga.nombre.trim().charAt(0).toLocaleUpperCase()}
      </span>
      <span className="pv-fila-t">
        <b>{liga.nombre}</b>
        <small>
          {liga.n_miembros === 1
            ? t("private_leagues_only_you")
            : t("private_leagues_people", { count: liga.n_miembros })}
        </small>
      </span>
      <span className={`pv-fila-p num${liga.puesto === 1 ? " primero" : ""}`}>
        {liga.puesto ? t("app_liga_privadas_ordinal", { puesto: liga.puesto }) : ""}
      </span>
    </Link>
  );
}

/** Marco compartido por /privadas y /privadas/[id]: evita recargar la lista al cambiar de liga. */
export function MarcoPrivadas({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const { estado, yo } = useSesionRequerida("/privadas");
  const medida = useMediaResuelta("(min-width: 1024px)");
  const esEscritorio = medida === true;
  const sesionLista = estado !== "cargando";
  const puedeCrear = !!yo?.puede_crear_liga;

  const { datos: ligas, cargando, fallo, refrescar: recargar } = useCache<LigaResumen[] | string>(
    sesionLista && estado === "dentro" ? "mis-ligas" : null,
    misLigas,
  );
  const [hoja, setHoja] = useState<"unirse" | "crear" | null>(null);

  const lista = Array.isArray(ligas) ? ligas : null;
  const ligaActivaId = params.id ?? (esEscritorio && lista && lista.length > 0 ? lista[0].id : null);

  const irA = (id: string) => {
    setHoja(null);
    recargar();
    router.push(`/privadas/${id}`);
  };

  const valor: EstadoPrivadas = {
    enMarco: true,
    estado,
    yo,
    puedeCrear,
    ligas,
    cargando,
    fallo,
    recargar,
    abrirUnirse: () => setHoja("unirse"),
    abrirCrear: () => setHoja("crear"),
    ligaActivaId,
    esEscritorio,
  };

  const falloLista = fallo || typeof ligas === "string";
  const cargandoLista = !falloLista && (!sesionLista || cargando || (estado === "dentro" && !yo && ligas === undefined));

  return (
    <PrivadasProvider valor={valor}>
      <main className="scroll lv-pagina pv pv-marco">
        <header className="cab pv-cab-esc">
          <h1 className="pv-maestro-titulo">{t("app_privadas_titulo")}</h1>
          <div className="cab-der">
            <Campana variante="cabecera" />
          </div>
        </header>

        <div className="pv-escritorio">
          <aside className="pv-maestro" aria-label={t("private_leagues_list_label")}>
            <div className="pv-maestro-acciones">
              {puedeCrear && (
                <button type="button" className="pv-boton" onClick={() => setHoja("crear")}>
                  {t("app_privadas_crear_menu")}
                </button>
              )}
              <button
                type="button"
                className={`pv-boton ${puedeCrear ? "neutro" : ""}${puedeCrear ? "" : " solo"}`.trim()}
                onClick={() => setHoja("unirse")}
              >
                {t("app_privadas_unirme_menu")}
              </button>
            </div>

            {cargandoLista ? (
              <EsqueletoLigas />
            ) : fallo || typeof ligas === "string" ? (
              <ErrorLiga
                titulo={t("private_leagues_load_error")}
                mensaje={typeof ligas === "string" ? ligas : t("private_leagues_retry_later")}
                accion={{ texto: t("private_leagues_retry"), onClick: recargar }}
              />
            ) : lista && lista.length > 0 ? (
              <nav className="pv-grupo-lista" aria-label={t("private_leagues_list_label")}>
                {lista.map((l) => (
                  <FilaMaestro key={l.id} liga={l} activa={l.id === ligaActivaId} />
                ))}
              </nav>
            ) : null}
          </aside>

          {/* Hasta saber el ancho no se monta nada: evita el paginador de móvil un instante en escritorio. */}
          <div className="pv-escenario">{medida === null ? null : children}</div>
        </div>

        <HojaUnirse abierta={hoja === "unirse"} onCerrar={() => setHoja(null)} onUnida={irA} />
        {puedeCrear && <HojaCrear abierta={hoja === "crear"} onCerrar={() => setHoja(null)} onCreada={irA} />}

        <BarraPestanas />
      </main>
    </PrivadasProvider>
  );
}
