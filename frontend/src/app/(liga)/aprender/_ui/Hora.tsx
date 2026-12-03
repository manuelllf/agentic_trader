"use client";

import { useLocale } from "next-intl";
import { useMontado } from "@/lib/montado";

export function Hora({ iso, formato, zona }: { iso: string; formato: "hora" | "dia" | "fecha"; zona?: string }) {
  const locale = useLocale();
  // La hora depende del reloj del navegador: no se pinta en el servidor ni en la hidratación.
  const montado = useMontado();
  if (!montado) return null;
  const opciones: Intl.DateTimeFormatOptions = formato === "hora"
    ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zona }
    : formato === "dia"
      ? { weekday: "long", day: "numeric", month: "long", timeZone: zona }
      : { day: "numeric", month: "long", timeZone: zona };
  const texto = new Intl.DateTimeFormat(locale, opciones).format(new Date(iso));
  return <time dateTime={iso}>{texto}</time>;
}
