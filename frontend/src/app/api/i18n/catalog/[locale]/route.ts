import { NextResponse } from "next/server";
import { loadMessages } from "@/i18n/messages";
import { LOCALES, type Locale } from "@/i18n/locale";

export async function GET(request: Request, { params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!LOCALES.includes(locale as Locale)) return new NextResponse(null, { status: 404 });
  const scope = new URL(request.url).searchParams.get("scope") === "all" ? "all" : "public";
  return NextResponse.json(await loadMessages(locale as Locale, scope), {
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
