"use client";

// Estado del plan y enlaces al portal de Lemon.

import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import type { Yo } from "@/lib/liga/api";
import type { ProductoPago, Suscripcion } from "@/lib/liga/pagos";
import { CLAVE_PLAN as CLAVE, PLANES_PRO, type PlanPro as Pro } from "../_ui/ListaPlanes";

function esPro(producto: string | null | undefined): producto is Pro {
  return PLANES_PRO.includes(producto as Pro);
}

type Props = {
  yo: Yo;
  suscripcion: Suscripcion | null;
  comprar?: (producto: ProductoPago) => Promise<{ url: string } | { error: string }>;
};

export function PlanCuentaVista({ yo, suscripcion, comprar: pedirCompra }: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const base = useId();
  const [comprando, setComprando] = useState<ProductoPago | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const actual = esPro(yo.plan_pago) ? yo.plan_pago : null;
  const proDelAdmin = yo.plan === "pro" && actual === null;

  async function comprar(producto: ProductoPago) {
    if (comprando || !pedirCompra) return;
    setComprando(producto);
    setAviso(null);
    const res = await pedirCompra(producto);
    if ("url" in res) {
      window.location.replace(res.url);
      return;
    }
    setComprando(null);
    setAviso(t(res.error as Parameters<typeof t>[0]));
  }

  const nombre = (p: Pro) => t(`planes_${CLAVE[p]}_nombre` as Parameters<typeof t>[0]);
  const formatear = (valor: string | null | undefined) => valor
    ? new Date(valor).toLocaleDateString(locale, { day: "numeric", month: "long" }) : null;
  const fecha = formatear(suscripcion?.renueva_en ?? yo.plan_pago_hasta);
  const fechaFin = formatear(suscripcion?.termina_en ?? suscripcion?.renueva_en
    ?? yo.plan_pago_hasta) ?? t("planes_fecha_no_disponible");
  const activa = !suscripcion || suscripcion.estado === "activa";
  const cancelada = suscripcion?.estado === "cancelada";

  return (
    <section className="form cuenta-plan" aria-labelledby={`${base}-titulo`}>
      {yo.plan === "gratis" ? (
        <>
          <span className="cu-badge-plan">{`${t("planes_plan_actual")}: ${t("planes_gratis")}`}</span>
          <h2 id={`${base}-titulo`} className="cuenta-plan-titulo">{t("planes_elige")}</h2>
          <p className="cuenta-plan-nota">{t("planes_intro")}</p>
          <div className="cu-plan-cards">
            {PLANES_PRO.map((p) => (
              <section className="cu-card cu-plan-card" key={p}>
                <div className="cu-plan-cab">
                  <h3 className="cu-plan-nombre">{nombre(p)}</h3>
                  <b className="cu-plan-precio num">{t(`planes_${CLAVE[p]}_precio` as Parameters<typeof t>[0])}</b>
                </div>
                <p className="cu-plan-detalle">{t(`planes_${CLAVE[p]}_detalle` as Parameters<typeof t>[0])}</p>
                <button type="button" className="cu-btn-app" disabled={comprando !== null}
                  onClick={() => void comprar(p)}>
                  {comprando === p ? t("planes_cargando") : t("planes_elegir")}
                </button>
              </section>
            ))}
            <section className="cu-card cu-plan-card">
              <div className="cu-plan-cab">
                <h3 className="cu-plan-nombre">{t("planes_liga_nombre")}</h3>
                <b className="cu-plan-precio num">{t("planes_liga_precio")}</b>
              </div>
              <p className="cu-plan-detalle">{t("planes_pase_detalle")}</p>
              <button type="button" className="cu-btn-app neutro" disabled={comprando !== null}
                onClick={() => void comprar("pack_liga")}>
                {comprando === "pack_liga" ? t("planes_cargando") : t("planes_comprar_pase")}
              </button>
            </section>
          </div>
        </>
      ) : (
        <>
          <h2 id={`${base}-titulo`} className="cuenta-plan-titulo">
            {actual ? t("planes_pro_titulo", { duracion: nombre(actual) }) : t("planes_pro")}
          </h2>
          {actual && activa && (
            <>
              <p className="cuenta-plan-nota">
                {`${t(`planes_${CLAVE[actual]}_precio` as Parameters<typeof t>[0])} ${t(`planes_${CLAVE[actual]}_periodo` as Parameters<typeof t>[0])}${fecha ? ` · ${t("planes_renueva", { fecha })}` : ""}`}
              </p>
              <p className="cuenta-plan-nota">{t("planes_pro_dos_ligas")}</p>
            </>
          )}
          {proDelAdmin && <p className="cuenta-plan-nota">{t("planes_pro_admin")}</p>}
          {actual && cancelada && (
            <>
              <p className="cuenta-plan-nota">{t("planes_cancelada", { fecha: fechaFin })}</p>
              <p className="cuenta-plan-nota">{t("planes_cancelada_ayuda")}</p>
            </>
          )}
          {actual && !activa && !cancelada && (
            <>
              <p className="aviso" role="status">{t("planes_atrasada")}</p>
              {suscripcion?.tarjeta_url && (
                <a className="btn pri" href={suscripcion.tarjeta_url} target="_blank"
                  rel="noopener noreferrer">{t("planes_actualizar_tarjeta")}</a>
              )}
            </>
          )}

          <div className="cu-plan-cards">
            {actual && suscripcion && (
              <section className="cu-card cuenta-plan-pago" aria-labelledby={`${base}-pago`}>
                <h3 id={`${base}-pago`} className="cu-plan-nombre">
                  {t("planes_suscripcion")}
                </h3>
                {suscripcion.tarjeta_marca && suscripcion.tarjeta_ultimos4 && (
                  <p className="cu-plan-detalle">{t("planes_tarjeta", {
                    marca: suscripcion.tarjeta_marca, ultimos: suscripcion.tarjeta_ultimos4,
                  })}</p>
                )}
                <p className="cu-plan-detalle">{t("planes_gestion_ayuda")}</p>
                {suscripcion.portal_url && (
                  <a className="btn pri" href={suscripcion.portal_url} target="_blank"
                    rel="noopener noreferrer">{t("planes_gestionar")}</a>
                )}
              </section>
            )}

            <section className="cu-card cuenta-plan-pase" aria-labelledby={`${base}-pase`}>
              <div className="cu-plan-cab">
                <h3 id={`${base}-pase`} className="cu-plan-nombre">{t("planes_liga_nombre")}</h3>
                <b className="cu-plan-precio num">{t("planes_liga_precio")}</b>
              </div>
              {yo.pase_liga && <p className="cu-plan-detalle">{t("planes_pase_tienes")}</p>}
              <p className="cu-plan-detalle">{t("planes_pase_detalle")}</p>
              <button type="button" className="cu-btn-app neutro" disabled={comprando !== null}
                onClick={() => void comprar("pack_liga")}>
                {comprando === "pack_liga" ? t("planes_cargando") : t("planes_comprar_pase")}
              </button>
            </section>
          </div>
        </>
      )}
      {aviso && <p className="aviso" role="alert">{aviso}</p>}
    </section>
  );
}
