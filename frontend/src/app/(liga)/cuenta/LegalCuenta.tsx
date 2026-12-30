"use client";

import Link from "@/components/Enlace";
import { useTranslations } from "next-intl";
import { BarraCuenta, Chevron, CuerpoCuenta } from "./marco";

export function LegalCuenta() {
  const t = useTranslations();
  const entradas = [
    { href: "/legal/aviso", texto: t("legal_notice_title") },
    { href: "/legal/terminos", texto: t("legal_terms_short") },
    { href: "/legal/privacidad", texto: t("legal_privacy_title") },
    { href: "/quienes-somos", texto: t("about_title") },
    { href: "/politica-editorial", texto: t("editorial_title") },
    { href: "/legal/cookies", texto: t("legal_cookies_title") },
    { href: "/legal/borrar-cuenta", texto: t("legal_delete_short") },
  ];

  return (
    <>
      <BarraCuenta titulo={t("account_legal")} />
      <CuerpoCuenta>
        <ul className="cu-lista-plana">
          {entradas.map((item) => (
            <li key={item.href}>
              <Link href={item.href} prefetch={false} className="cu-fila-plana">
                <span>{item.texto}</span>
                <Chevron />
              </Link>
            </li>
          ))}
        </ul>
      </CuerpoCuenta>
    </>
  );
}
