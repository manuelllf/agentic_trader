import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MensajesCliente } from "@/i18n/MensajesCliente";
import { metadataSinIndexar } from "@/lib/sitio";
import { HaloAmbiental } from "@/app/(liga)/_ui/HaloAmbiental";

// Página del enlace del correo de recuperación: fuera del índice, sin referrer al salir
// (el token nunca debe viajar a otro origen en la cabecera Referer).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    ...metadataSinIndexar(`${t("account_recuperacion_titulo")} · Vennett`),
    referrer: "no-referrer",
  };
}

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="lg">
      {/* El enlace guarda su token y limpia la dirección antes de que la app arranque:
          después, el router repondría la dirección con el token al montar. */}
      <script
        dangerouslySetInnerHTML={{
          __html:
            "try{var h=new URLSearchParams(location.hash.slice(1));var p=h.get('token')?h:new URLSearchParams(location.search);var tok=p.get('token');if(tok){sessionStorage.setItem('vennett-enlace-recuperacion',JSON.stringify({token:tok,accion:p.get('accion')}));history.replaceState(history.state,'',location.pathname);}}catch(e){}",
        }}
      />
      <HaloAmbiental base />
      <MensajesCliente ambito="cuenta">{children}</MensajesCliente>
    </div>
  );
}
