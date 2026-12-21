// Iconos SVG de la maqueta (docs/liguilla/publica/iconos.js), rejilla 24x24, trazo 1,75.

const BASE_SVG = {
  viewBox: "0 0 24 24",
  width: 24,
  height: 24,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true as const,
  focusable: "false" as const,
};

export function IconoCalculadora() {
  return (
    <svg {...BASE_SVG}>
      <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
      <rect x="8" y="6.5" width="8" height="3" rx="0.8" />
      <path d="M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 17h.01M12 17h.01M15.5 17h.01" />
    </svg>
  );
}

export function IconoCheck() {
  return (
    <svg {...BASE_SVG}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function IconoLibro() {
  return (
    <svg {...BASE_SVG}>
      <path d="M12 6c-1.5-1.3-3.5-2-7-2v13c3.5 0 5.5.7 7 2 1.5-1.3 3.5-2 7-2V4c-3.5 0-5.5.7-7 2Z" />
      <path d="M12 6v13" />
    </svg>
  );
}

export function IconoPapel() {
  return (
    <svg {...BASE_SVG}>
      <path d="M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V5a1.5 1.5 0 0 1 1-1.5z" />
      <path d="M9.5 12h5M9.5 15.5h5" />
    </svg>
  );
}
