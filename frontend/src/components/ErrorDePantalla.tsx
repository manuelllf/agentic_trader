"use client";

// Pantalla de error compartida entre liga, blog y críptico: tres salidas con los textos de system.
import { useTranslations } from "next-intl";
import Link from "@/components/Enlace";
import { useEffect, useState, type ReactNode } from "react";
import { reportarError } from "@/lib/liga/errores";
import "@/app/(liga)/liga/ranking.css";
import "@/app/(liga)/_ui/grupos.css";
import "@/app/(liga)/_ui/paginas.css";

type Fase = "pendiente" | "enviando" | "enviado" | "fallo";

export default function ErrorDePantalla({ error, reset, cabecera }: {
  error: Error & { digest?: string }; reset: () => void; cabecera?: ReactNode;
}) {
  const t = useTranslations();
  const [fase, setFase] = useState<Fase>("pendiente");
  useEffect(() => { console.error(error); }, [error]);

  const reportar = async () => {
    setFase("enviando");
    const ok = await reportarError({
      codigo: error.digest?.slice(0, 20) ?? null,
      pantalla: window.location.pathname,
      mensaje: `La pantalla no se pudo mostrar: ${error.message}`.slice(0, 500),
    });
    setFase(ok ? "enviado" : "fallo");
  };

  return (
    <main className="scroll lv-pagina pg-pagina">
      {cabecera}
      <div className="pg">
        <div className="pg-vacio">
          <svg className="ico" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2"
               strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21.4 7.6 4.6 37a3 3 0 0 0 2.6 4.5h33.6a3 3 0 0 0 2.6-4.5L26.6 7.6a3 3 0 0 0-5.2 0Z" />
            <path d="M24 18v10M24 34v.4" />
          </svg>
          <h1>{t("system_error_titulo")}</h1>
          <p>{t("system_error_pantalla")}</p>
          <div className="acciones">
            <button type="button" className="cu-boton" onClick={reset}>{t("system_error_reintentar")}</button>
            <Link className="cu-boton tintado" href="/liga">{t("system_error_ir_liga")}</Link>
            {fase === "enviado" ? (
              <p className="estado" role="status">{t("system_error_gracias")}</p>
            ) : (
              <>
                <button type="button" className="pg-enlace" disabled={fase === "enviando"} onClick={reportar}>
                  {fase === "enviando" ? t("system_error_enviando") : t("system_error_reportar")}
                </button>
                {fase === "fallo" && (
                  <p className="estado" role="status">{t("system_error_envio_fallo")}</p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
