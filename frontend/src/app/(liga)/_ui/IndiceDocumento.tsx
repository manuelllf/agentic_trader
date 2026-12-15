"use client";

import { useEffect, useState } from "react";

type Seccion = { id: string; texto: string };

function crearSlug(texto: string, indice: number, usados: Set<string>): string {
  const base = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || `sec-${indice + 1}`;
  let candidato = base;
  let n = 2;
  while (usados.has(candidato)) {
    candidato = `${base}-${n}`;
    n += 1;
  }
  usados.add(candidato);
  return candidato;
}

// Construye el índice lateral desde los h2 reales del documento para evitar duplicar títulos.
// Solo se muestra con 3 o más apartados y en escritorio (oculto bajo 1024 px por CSS).
export function IndiceDocumento({ etiqueta }: { etiqueta: string }) {
  const [secciones, setSecciones] = useState<Seccion[]>([]);
  const [activa, setActiva] = useState("");

  useEffect(() => {
    const raiz = document.querySelector<HTMLElement>(".pg-doc");
    if (!raiz) return;
    const encabezados = Array.from(raiz.querySelectorAll<HTMLHeadingElement>(":scope > h2"));
    if (encabezados.length < 3) return;

    const usados = new Set<string>();
    const lista = encabezados.map((h, i) => {
      const texto = h.textContent?.trim() ?? "";
      const id = h.id || crearSlug(texto, i, usados);
      usados.add(id);
      if (!h.id) h.id = id;
      return { id, texto };
    });

    const actualizarActiva = () => {
      const corte = 120;
      let actual = lista[0].id;
      for (const h of encabezados) {
        if (h.getBoundingClientRect().top <= corte) actual = h.id;
        else break;
      }
      const docAlto = document.documentElement.scrollHeight;
      if (window.scrollY > 0 && docAlto > window.innerHeight && window.innerHeight + window.scrollY >= docAlto - 4) {
        actual = lista[lista.length - 1].id;
      }
      setActiva(actual);
    };

    const frame = requestAnimationFrame(() => {
      setSecciones(lista);
      actualizarActiva();
    });

    window.addEventListener("scroll", actualizarActiva, { passive: true });
    window.addEventListener("resize", actualizarActiva, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", actualizarActiva);
      window.removeEventListener("resize", actualizarActiva);
    };
  }, []);

  if (secciones.length < 3) return null;

  return (
    <nav className="pg-indice pg-doc-indice" aria-label={etiqueta}>
      <p className="pg-indice-titulo">{etiqueta}</p>
      {secciones.map((s, i) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          aria-current={activa === s.id ? "location" : undefined}
          onClick={() => setActiva(s.id)}
        >
          <span>{i + 1}</span>
          {s.texto}
        </a>
      ))}
    </nav>
  );
}
