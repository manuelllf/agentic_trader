"use client";

import Link from "@/components/Enlace";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { misLigas, verLiga, type LigaResumen } from "@/lib/liga/api";
import { precargar, useCache } from "@/lib/liga/cache";
import { prepararNavegacionDesdeHoja } from "@/lib/liga/capas";
import { BarraPestanas, ErrorLiga } from "../_ui";
import { useMediaResuelta } from "../_ui/useMedia";
import { useSesionRequerida } from "../_sesion/SesionContext";
import { HojaCrear, HojaUnirse } from "./Hojas";
import { PrivadasProvider, type EstadoPrivadas } from "./PrivadasContext";
import "../liga/ranking.css";
import "./privadas.css";

/** Fila de la lista maestra en escritorio: nombre, papel en la liga y personas. */
function FilaMaestro({ liga, activa }: { liga: LigaResumen; activa: boolean }) {
  const t = useTranslations();
  const papel = liga.es_dueno ? t("private_leagues_role_owner") : t("private_leagues_role_member");
  const gente = liga.n_miembros === 1
    ? t("private_leagues_only_you")
    : t("private_leagues_people", { count: liga.n_miembros });
  const acercar = () => precargar(`liga:${liga.id}`, (senal) => verLiga(liga.id, senal));
  return (
    <Link
      href={`/privadas/${liga.id}`}
      prefetch={false}
      className={`pv-fila${activa ? " activa" : ""}`}
      aria-current={activa ? "page" : undefined}
      onPointerEnter={acercar} onPointerDown={acercar} onFocus={acercar}
    >
      <span className="pv-fila-t">
        <b>{liga.nombre}</b>
        <small>{`${papel} · ${gente}`}</small>
      </span>
      <svg className="pv-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m9 6 6 6-6 6" />
      </svg>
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
    prepararNavegacionDesdeHoja();
    setHoja(null);
    recargar();
    router.replace(`/privadas/${id}`);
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
        <div className="pv-escritorio">
          <aside className="pv-maestro" aria-label={t("private_leagues_list_label")}>
            <h1 className="pv-maestro-titulo">{t("app_privadas_titulo")}</h1>
            <div className="pv-maestro-acciones">
              {puedeCrear && (
                <button type="button" className="pv-boton neutro" onClick={() => setHoja("crear")}>
                  {t("app_privadas_crear_menu")}
                </button>
              )}
              <button
                type="button"
                className="pv-boton neutro"
                onClick={() => setHoja("unirse")}
              >
                {t("app_privadas_unirme_menu")}
              </button>
            </div>

            {cargandoLista ? null : fallo || typeof ligas === "string" ? (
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
