"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Campana } from "../_avisos/Campana";
import { Sesion } from "../_sesion/Sesion";
import { ErrorLiga, HaloAmbiental } from "../_ui";
import { EsqueletoRanking } from "../liga/ListaRanking";
import { HojaElegirLiga } from "./Hojas";
import { LigaIdProvider, usePrivadas } from "./PrivadasContext";
import PrivadaDetalle from "./[id]/page";

/** Menú «+» de la cabecera en móvil y tablet: unirse siempre; crear, si la cuenta puede. */
function MenuMas({
  puedeCrear,
  alUnirse,
  alCrear,
}: {
  puedeCrear: boolean;
  alUnirse: () => void;
  alCrear: () => void;
}) {
  const t = useTranslations();
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => { if (!raiz.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  return (
    <div className="pv-menu-raiz" ref={raiz}>
      <button
        type="button"
        className="pv-mas"
        aria-label={t("private_leagues_add_menu")}
        aria-haspopup="menu"
        aria-expanded={abierto}
        onClick={() => setAbierto((a) => !a)}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
          strokeLinecap="round" aria-hidden="true">
          <path d="M12 4.5v15M4.5 12h15" />
        </svg>
      </button>
      {abierto && (
        <div className="pv-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setAbierto(false); alUnirse(); }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14" />
              <path d="M9 8l4 4-4 4M13 12H3" />
            </svg>
            {t("private_leagues_join_button")}
          </button>
          {puedeCrear && (
            <button type="button" role="menuitem" onClick={() => { setAbierto(false); alCrear(); }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              {t("private_leagues_create_button")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Última página del paginador (o única sin ligas): replica PaginaOtraLiga de la app. */
export function PaginaOtraLiga({
  tieneLigas,
  puedeCrear,
  alCrear,
  alUnirme,
}: {
  tieneLigas: boolean;
  puedeCrear: boolean;
  alCrear: () => void;
  alUnirme: () => void;
}) {
  const t = useTranslations();
  return (
    <section className="pv-otra" aria-labelledby={tieneLigas ? "pv-otra-titulo" : "pv-vacio-titulo"}>
      <h2 id={tieneLigas ? "pv-otra-titulo" : "pv-vacio-titulo"} className="pv-otra-titulo">
        {tieneLigas ? t("private_leagues_other_title") : t("private_leagues_hero_title")}
      </h2>
      <p className="pv-otra-texto">
        {tieneLigas ? t("private_leagues_other_text") : t("private_leagues_hero_text")}
      </p>
      <div className="pv-otra-acciones">
        {puedeCrear && (
          <button type="button" className="pv-boton" onClick={alCrear}>
            {t("app_privadas_crear_menu")}
          </button>
        )}
        <button type="button" className={`pv-boton${puedeCrear ? " neutro" : ""}`} onClick={alUnirme}>
          {t("app_privadas_unirme_menu")}
        </button>
      </div>
    </section>
  );
}

/** Experiencia móvil y tablet: abre directamente una liga, desliza entre ligas y el título cambia de liga. */
export function PaginadorLigas({ idInicial }: { idInicial?: string }) {
  const t = useTranslations();
  const ctx = usePrivadas();
  const paginadorRef = useRef<HTMLDivElement>(null);
  // null: aún en la liga con la que se entró; se coloca una sola vez para no pisar el deslizamiento.
  const [pagina, setPagina] = useState<number | null>(null);
  const [hojaLigas, setHojaLigas] = useState(false);
  const colocado = useRef(false);

  const lista = Array.isArray(ctx?.ligas) ? ctx.ligas : [];
  const totalPaginas = lista.length + 1;
  const inicial = Math.max(0, lista.findIndex((l) => l.id === idInicial));
  const paginaSegura = Math.max(0, Math.min(pagina ?? inicial, totalPaginas - 1));
  const ligaActiva = lista[paginaSegura] ?? null;

  const irAPagina = (idx: number, suave = true) => {
    const seguro = Math.max(0, Math.min(idx, totalPaginas - 1));
    setPagina(seguro);
    const el = paginadorRef.current;
    if (el && el.clientWidth > 0) {
      el.scrollTo({ left: seguro * el.clientWidth, behavior: suave ? "smooth" : "auto" });
    }
    const destino = lista[seguro];
    try {
      window.history.replaceState(null, "", destino ? `/privadas/${destino.id}` : "/privadas");
    } catch { /* sin historial en pruebas */ }
  };

  useEffect(() => {
    if (colocado.current || lista.length === 0) return;
    const el = paginadorRef.current;
    if (el && el.clientWidth > 0) {
      el.scrollTo({ left: inicial * el.clientWidth, behavior: "auto" });
      colocado.current = true;
    }
  }, [lista.length, inicial]);

  const alDesplazar = () => {
    const el = paginadorRef.current;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.max(0, Math.min(totalPaginas - 1, Math.round(el.scrollLeft / el.clientWidth)));
    if (idx !== paginaSegura) {
      setPagina(idx);
      const destino = lista[idx];
      try {
        window.history.replaceState(null, "", destino ? `/privadas/${destino.id}` : "/privadas");
      } catch { /* sin historial en pruebas */ }
    }
  };

  const sesionLista = ctx ? ctx.estado !== "cargando" : true;
  const fallo = ctx?.fallo || typeof ctx?.ligas === "string";
  const cargando = !fallo && (!ctx || !sesionLista || ctx.cargando || (ctx.estado === "dentro" && !ctx.yo && ctx.ligas === undefined));
  const puedeCrear = Boolean(ctx?.puedeCrear);
  const abrirUnirse = ctx?.abrirUnirse ?? (() => {});
  const abrirCrear = ctx?.abrirCrear ?? (() => {});


  return (
    <div className="pv-movil">
      <header className="cab centrada pv-cab-movil">
        <Sesion />
        {/* Como la app: título fijo; se cambia de liga deslizando o con los puntos de abajo. */}
        <h1 className="cab-titulo">{t("private_leagues_title")}</h1>
        <div className="cab-der">
          <MenuMas puedeCrear={puedeCrear} alUnirse={abrirUnirse} alCrear={abrirCrear} />
          <Campana variante="cabecera" />
        </div>
      </header>

      {cargando ? (
        <div className="pv-movil-pad"><EsqueletoRanking filas={4} /></div>
      ) : fallo ? (
        <ErrorLiga
          titulo={t("private_leagues_load_error")}
          mensaje={typeof ctx?.ligas === "string" ? ctx.ligas : t("private_leagues_retry_later")}
          accion={{ texto: t("private_leagues_retry"), onClick: ctx?.recargar ?? (() => {}) }}
        />
      ) : (
        <>
          {totalPaginas > 1 && (
            <div
              className="pv-puntos"
              role="tablist"
              aria-label={t("private_leagues_page_of", { current: paginaSegura + 1, total: totalPaginas })}
            >
              {Array.from({ length: totalPaginas }, (_, i) => {
                const l = lista[i];
                const etiqueta = l ? l.nombre : t("private_leagues_other_title");
                return (
                  <button
                    key={l?.id ?? "otra"}
                    type="button"
                    role="tab"
                    aria-selected={i === paginaSegura}
                    aria-label={etiqueta}
                    className={`pv-punto${i === paginaSegura ? " activo" : ""}`}
                    onClick={() => irAPagina(i)}
                  />
                );
              })}
            </div>
          )}

          <div className="pv-paginador" ref={paginadorRef} onScroll={alDesplazar}>
            {/* Solo la liga visible y sus vecinas piden su detalle; las demás se cargan al acercarse. */}
            {lista.map((liga, i) => (
              <section key={liga.id} className="pv-pagina" aria-label={liga.nombre}>
                {Math.abs(i - paginaSegura) <= 1 && (
                  <LigaIdProvider id={liga.id} resumen={liga} enPaginador activa={i === paginaSegura}>
                    <PrivadaDetalle />
                  </LigaIdProvider>
                )}
              </section>
            ))}

            <section key="otra" className="pv-pagina" aria-label={t("private_leagues_other_title")}>
              {paginaSegura === lista.length && <HaloAmbiental pagina />}
              <PaginaOtraLiga
                tieneLigas={lista.length > 0}
                puedeCrear={puedeCrear}
                alCrear={abrirCrear}
                alUnirme={abrirUnirse}
              />
            </section>
          </div>
        </>
      )}

      <HojaElegirLiga
        abierta={hojaLigas}
        onCerrar={() => setHojaLigas(false)}
        ligas={lista}
        activaId={ligaActiva?.id ?? null}
        puedeCrear={puedeCrear}
        onElegir={(id) => {
          const idx = lista.findIndex((l) => l.id === id);
          if (idx >= 0) irAPagina(idx);
        }}
        onUnirse={abrirUnirse}
        onCrear={abrirCrear}
      />
    </div>
  );
}
