"use client";

import { useEffect, useState } from "react";
import type { Yo } from "@/lib/liga/api";
import { abrirPago, leerSuscripcion, type Suscripcion } from "@/lib/liga/pagos";
import { PlanCuentaVista } from "./PlanCuentaVista";

export function PlanCuenta({ yo }: { yo: Yo }) {
  // La suscripción lleva el plan con el que se pidió: si el plan cambia, no se muestra la anterior.
  const [leida, setLeida] = useState<{ plan: Yo["plan_pago"]; suscripcion: Suscripcion | null } | null>(null);
  const suscripcion = yo.plan_pago && leida?.plan === yo.plan_pago ? leida.suscripcion : null;

  useEffect(() => {
    if (!yo.plan_pago) return;
    const plan = yo.plan_pago;
    let vigente = true;
    leerSuscripcion().then((res) => {
      if (vigente) setLeida({ plan, suscripcion: "error" in res ? null : res });
    });
    return () => { vigente = false; };
  }, [yo.plan_pago]);

  return <PlanCuentaVista yo={yo} suscripcion={suscripcion} comprar={abrirPago} />;
}
