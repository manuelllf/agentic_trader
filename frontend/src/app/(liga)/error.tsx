"use client";

import ErrorDePantalla from "@/components/ErrorDePantalla";
import { Sesion } from "./_sesion/Sesion";

// Reutiliza la pantalla común añadiendo la cabecera con sesión propia de la liga.
export default function ErrorLiga({ error, reset }: {
  error: Error & { digest?: string }; reset: () => void;
}) {
  return (
    <ErrorDePantalla
      error={error}
      reset={reset}
      cabecera={<header className="cab centrada"><Sesion /><span /><span /></header>}
    />
  );
}
