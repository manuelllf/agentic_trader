import type { MetadataRoute } from "next";
import { BOTS_IA } from "@/lib/botsIA";
import { URL_PUBLICA } from "@/lib/sitio";

const REGLAS_PUBLICAS = {
  allow: "/",
  disallow: ["/api/", "/admin/", "/cuenta/", "/blog/boletin/", "/en/blog/newsletter/"],
};

export default function robots(): MetadataRoute.Robots {
  if (process.env.VERCEL_ENV !== "production") {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: [
      { userAgent: "*", ...REGLAS_PUBLICAS },
      ...BOTS_IA.map((bot) => ({ userAgent: bot.nombre, ...REGLAS_PUBLICAS })),
    ],
    sitemap: [`${URL_PUBLICA}/sitemap.xml`, `${URL_PUBLICA}/sitemap-screens.xml`],
  };
}
