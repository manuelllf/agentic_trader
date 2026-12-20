// Icono propio por pantalla: un trazo reconocible por idea, rejilla 24x24 como los demás iconos públicos.
import type { ReactNode } from "react";
import type { PantallaId } from "../catalogo";

const TRAZOS: Record<PantallaId, ReactNode> = {
  semi: (
    <>
      <rect x="7" y="7" width="10" height="10" rx="2" />
      <path d="M9.5 7V4M14.5 7V4M9.5 20v-3M14.5 20v-3M7 9.5H4M7 14.5H4M20 9.5h-3M20 14.5h-3" />
    </>
  ),
  software: <path d="M8 6 3.5 12 8 18M16 6l4.5 6L16 18M13.5 4.5l-3 15" />,
  salud: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  industriales: (
    <>
      <path d="M4 20.5V10l5 3.2V10l5 3.2V5.5H17v15" />
      <path d="M3 20.5h18" />
      <path d="M8 16.8h.01M12 16.8h.01M16 16.8h.01" />
    </>
  ),
  energia: <path d="M13 2.5 4.5 13.5H11L9.5 21.5l8.5-11H11.5L13 2.5z" />,
  financieras: (
    <>
      <path d="M3.5 10.5 12 4l8.5 6.5" />
      <path d="M4.5 10.5h15M6 10.5v9M10 10.5v9M14 10.5v9M18 10.5v9M4 19.5h16" />
    </>
  ),
  per_bajo: (
    <>
      <path d="M4 4h7l9 9-7 7-9-9z" />
      <circle cx="8" cy="8" r="1.4" />
    </>
  ),
  roe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  pequenas: (
    <>
      <path d="M12 21v-7.5" />
      <path d="M12 13.5C12 10 9.6 8 5.5 7.6c.3 4.1 2.7 6.2 6.5 5.9z" />
      <path d="M12 11.5c0-3.4 2.2-5.4 6-5.9-.3 3.9-2.4 6-6 5.9z" />
      <path d="M4.5 21h15" />
    </>
  ),
  medianas: (
    <>
      <path d="M12 3l7 2.4V11c0 4.8-3 8.3-7 10-4-1.7-7-5.2-7-10V5.4z" />
      <path d="m9 11.6 2.2 2.2 4.3-4.6" />
    </>
  ),
  margen: (
    <>
      <path d="M19 5 5 19" />
      <circle cx="7.5" cy="7.5" r="2.6" />
      <circle cx="16.5" cy="16.5" r="2.6" />
    </>
  ),
  crecimiento: (
    <>
      <path d="M4 17.5 9 12.5l3.5 3.5L19 9.5" />
      <path d="M15 9.5h4v4" />
    </>
  ),
  caja: (
    <>
      <rect x="3.5" y="6" width="17" height="13" rx="2.5" />
      <path d="M15.5 9.8h5v4.7h-5a2.35 2.35 0 0 1 0-4.7z" />
    </>
  ),
  top500: (
    <>
      <path d="M7.5 3.5h9V9a4.5 4.5 0 0 1-9 0z" />
      <path d="M7.5 5H4.8a2.4 2.4 0 0 0 2.5 4.4M16.5 5h2.7a2.4 2.4 0 0 1-2.5 4.4" />
      <path d="M12 13.5v3M9 20.5h6M12 16.5v4" />
    </>
  ),
  low500: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v6.8M8.8 12.2 12 15.4l3.2-3.2" />
    </>
  ),
  subidas: (
    <>
      <path d="M4 16 9 10.5l3.8 3.8L19 7.5" />
      <path d="M15.2 7.5H19V11" />
    </>
  ),
  bajadas: (
    <>
      <path d="M4 8l5 5.5 3.8-3.8L19 16.5" />
      <path d="M15.2 16.5H19V13" />
    </>
  ),
  mas_usadas: (
    <>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3.8 19.6c.7-3 2.7-4.6 5.2-4.6s4.5 1.6 5.2 4.6" />
      <circle cx="17.4" cy="9.6" r="2.3" />
      <path d="M16.2 15.2c2 .5 3.4 1.9 3.9 4.1" />
    </>
  ),
};

export function IconoPantalla({ id }: { id: PantallaId }) {
  return (
    <span className="tile" aria-hidden="true">
      <span className="icono">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round">
          {TRAZOS[id]}
        </svg>
      </span>
    </span>
  );
}
