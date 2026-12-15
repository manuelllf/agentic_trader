"use client";

import { notFound } from "next/navigation";
import { PaginaCuenta } from "../PaginaCuenta";
import { asistentesMcpHabilitado } from "./habilitado";

export default function AsistentesPagina() {
  if (!asistentesMcpHabilitado()) notFound();
  return <PaginaCuenta pantalla="asistentes" />;
}
