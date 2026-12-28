"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { ErrorLiga } from "../_ui";
import { EsqueletoRanking } from "../liga/ListaRanking";
import { PaginadorLigas, PaginaOtraLiga } from "./PaginadorLigas";
import { LigaIdProvider, usePrivadas } from "./PrivadasContext";
import PrivadaDetalle from "./[id]/page";

export default function Privadas() {
  const t = useTranslations();
  const router = useRouter();
  const ctx = usePrivadas();

  const lista = Array.isArray(ctx?.ligas) ? ctx.ligas : null;
  const primera = lista && lista.length > 0 ? lista[0] : null;
  const esEscritorio = Boolean(ctx?.esEscritorio);

  useEffect(() => {
    if (esEscritorio && primera) {
      router.replace(`/privadas/${primera.id}`);
    }
  }, [esEscritorio, primera, router]);

  if (!esEscritorio) {
    return <PaginadorLigas />;
  }

  const sesionLista = ctx ? ctx.estado !== "cargando" : true;
  const falloLista = ctx?.fallo || typeof ctx?.ligas === "string";
  const cargando = !falloLista && (!ctx || !sesionLista || ctx.cargando || (ctx.estado === "dentro" && !ctx.yo && ctx.ligas === undefined));

  if (cargando) {
    return (
      <div className="pv-detalle">
        <div className="pv-dos">
          <div className="pv-principal">
            <EsqueletoRanking filas={5} />
          </div>
        </div>
      </div>
    );
  }

  if (ctx.fallo || typeof ctx.ligas === "string") {
    return (
      <div className="pv-vacio-esc">
        <ErrorLiga
          titulo={t("private_leagues_load_error")}
          mensaje={typeof ctx.ligas === "string" ? ctx.ligas : t("private_leagues_retry_later")}
          accion={{ texto: t("private_leagues_retry"), onClick: ctx.recargar }}
        />
      </div>
    );
  }

  if (primera) {
    return (
      <LigaIdProvider id={primera.id} resumen={primera}>
        <PrivadaDetalle />
      </LigaIdProvider>
    );
  }

  return (
    <div className="pv-vacio-esc">
      <PaginaOtraLiga
        tieneLigas={false}
        puedeCrear={ctx.puedeCrear}
        alCrear={ctx.abrirCrear}
        alUnirme={ctx.abrirUnirse}
      />
    </div>
  );
}
