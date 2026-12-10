"use client";

import Link from "@/components/Enlace";
import { useTranslations } from "next-intl";
import { AvisoIdioma } from "@/components/AvisoIdioma";
import { SelectorIdioma } from "@/components/SelectorIdioma";
import { useLanguage } from "@/i18n/Provider";
import { useSesion } from "../_sesion/SesionContext";
import { CLAVE_PLAN, ListaPlanes } from "../_ui/ListaPlanes";
import { Marca } from "../_ui/Marca";

const PLAN_EN_CUENTA = "/cuenta/plan";

/** Planes y precios a la vista de todos: salen del catálogo, sin llamar a la API. Elegir manda a
 *  crear cuenta (y de ahí al plan) o, con sesión, directo a la cuenta, donde se paga. */
export function PlanesPublicos() {
  const t = useTranslations();
  const { estado } = useSesion();
  const { locale, changing, selectLocale } = useLanguage();
  // Mientras no se sabe si hay sesión se deja el enlace de alta, que es el que ve quien rastrea la página.
  const destino = estado === "dentro" ? PLAN_EN_CUENTA : `/registrar?next=${PLAN_EN_CUENTA}`;
  return (
    <main className="sencilla">
      <header className="sencilla-top">
        <Link href="/" className="wordmark"><Marca /></Link>
      </header>
      <section className="sencilla-cuerpo arriba" aria-labelledby="titular">
        <div className="ajustes">
          <h1 id="titular">{t("planes_titulo")}</h1>
          <div className="form cuenta-plan">
            <p className="cuenta-plan-nota">{t("planes_intro")}</p>
            <ListaPlanes accion={(producto) => (
              <>
                <span className="planes-precio" hidden>
                  {t(`planes_${CLAVE_PLAN[producto]}_detalle` as Parameters<typeof t>[0]).split(" · ")[0]}
                </span>
                <Link href={destino} className="btn small">{t("planes_elegir")}</Link>
              </>
            )} />
          </div>
        </div>
      </section>
      <footer className="pie-idioma-publico">
        <SelectorIdioma actual={locale} etiqueta={t("common_idioma")} deshabilitado={changing} onElegir={selectLocale} />
        <AvisoIdioma idioma={locale} onElegir={selectLocale} />
      </footer>
    </main>
  );
}
