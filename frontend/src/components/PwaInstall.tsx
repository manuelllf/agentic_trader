"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Flag en localStorage: el aviso de instalación se muestra UNA sola vez por navegador, en cualquier página pública.
const SEEN_KEY = "pwa_install_seen";

export default function PwaInstall({ textos }: { textos: { titulo: string; texto: string; accion: string; cerrar: string } }) {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Registrar el service worker.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    // Si ya se enseñó una vez, no volver a registrarlo (Chrome relanza el evento en cada navegación).
    if (localStorage.getItem(SEEN_KEY)) return;

    // Capturar el evento de instalación, marcarlo como visto y dejar el aviso hasta que la persona decida.
    const onPrompt = (e: Event) => {
      e.preventDefault();
      localStorage.setItem(SEEN_KEY, "1"); // marcado: no volverá a aparecer nunca más
      setPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  const install = async () => {
    if (!prompt) return;
    setVisible(false);
    await prompt.prompt();
    setPrompt(null);
  };

  if (!visible) return null;

  return (
    <aside className="pwa-install" aria-label={textos.titulo}>
      {/* Icono de 40 px: sin next/image, que no está en el bundle de todas las rutas y rompía la página. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/favicon.svg?v=vennett-12" alt="" width={40} height={40} />
      <p>
        <strong>Vennett</strong>
        <span>{textos.texto}</span>
      </p>
      <button type="button" onClick={install} className="pwa-install-action">
        {textos.accion}
      </button>
      <button type="button" onClick={() => setVisible(false)} className="pwa-install-cerrar" aria-label={textos.cerrar}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </aside>
  );
}
