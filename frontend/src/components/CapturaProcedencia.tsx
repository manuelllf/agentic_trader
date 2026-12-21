"use client";

// Lee una sola vez la llegada al documento en memoria, junto a la analítica pública.
import { useEffect } from "react";
import { capturarProcedencia } from "@/lib/liga/procedencia";

export default function CapturaProcedencia() {
  useEffect(() => {
    capturarProcedencia();
  }, []);
  return null;
}
