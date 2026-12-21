import { describe, expect, it } from "vitest";
import inventarioCookies from "@vennett/textos/inventario-cookies.json";
import {
  BLOQUES,
  FECHA_LEGAL,
  RESUMEN,
  VERSION_LEGAL,
  type Bloque,
  type Linea,
  type Parte,
} from "./legal";

function clavesDeLinea(linea: Linea): string[] {
  const claves: string[] = [];
  for (const parte of linea as Parte[]) {
    if (typeof parte === "string") claves.push(parte);
    else if ("b" in parte) claves.push(parte.b);
  }
  return claves;
}

function clavesDeBloques(bloques: Bloque[]): string[] {
  const claves: string[] = [];
  for (const bloque of bloques) {
    if ("h2" in bloque) claves.push(bloque.h2);
    else if ("p" in bloque) claves.push(...clavesDeLinea(bloque.p));
    else if ("ul" in bloque) for (const linea of bloque.ul) claves.push(...clavesDeLinea(linea));
    else if ("tabla" in bloque) {
      claves.push(...bloque.tabla.cab);
      for (const fila of bloque.tabla.filas) for (const linea of fila) claves.push(...clavesDeLinea(linea));
    }
  }
  return claves;
}

function textosLiterales(bloques: Bloque[]): string[] {
  const textos: string[] = [];
  const deLinea = (linea: Linea) => {
    for (const parte of linea as Parte[]) {
      if (typeof parte === "object" && "t" in parte) textos.push(parte.t);
    }
  };
  for (const bloque of bloques) {
    if ("p" in bloque) deLinea(bloque.p);
    else if ("ul" in bloque) for (const linea of bloque.ul) deLinea(linea);
  }
  return textos;
}

describe("nombre del titular", () => {
  it("el aviso legal usa el nombre completo y términos y privacidad el corto", () => {
    expect(textosLiterales(BLOQUES.aviso)).toContain("Manuel Llao Freire");
    expect(textosLiterales(BLOQUES.terminos)).toContain("Manuel Llao");
    expect(textosLiterales(BLOQUES.privacidad)).toContain("Manuel Llao");
    expect(textosLiterales(BLOQUES.terminos)).not.toContain("Manuel Llao Freire");
    expect(textosLiterales(BLOQUES.privacidad)).not.toContain("Manuel Llao Freire");
  });
});

describe("versión legal", () => {
  it("es la 7 con fecha 2026-12-17, como la web", () => {
    expect(VERSION_LEGAL).toBe("7");
    expect(FECHA_LEGAL).toBe("2026-12-17");
  });
});

describe("términos", () => {
  it("incluye el párrafo de asistentes tras el de la IA", () => {
    const claves = clavesDeBloques(BLOQUES.terminos);
    expect(claves).toContain("legal_terms_assistants");
    expect(claves.indexOf("legal_terms_assistants")).toBeGreaterThan(claves.indexOf("legal_terms_ai_text"));
    expect(claves.indexOf("legal_terms_assistants")).toBeLessThan(claves.indexOf("legal_terms_credits_pro"));
  });
});

describe("privacidad", () => {
  it("el resumen incluye el punto 6 de los asistentes", () => {
    expect(RESUMEN.privacidad).toContain("legal_privacy_summary_6");
    expect(RESUMEN.privacidad).toHaveLength(6);
  });

  it("incluye la fila de datos de conexiones de asistentes tras el uso de la IA", () => {
    const claves = clavesDeBloques(BLOQUES.privacidad);
    expect(claves).toContain("legal_privacy_assistant_connections");
    expect(claves).toContain("legal_privacy_assistant_connections_data");
    expect(claves.indexOf("legal_privacy_assistant_connections")).toBeGreaterThan(
      claves.indexOf("legal_privacy_ai_usage"),
    );
  });

  it("incluye la base legal de los asistentes con el art. 6.1.a", () => {
    const claves = clavesDeBloques(BLOQUES.privacidad);
    expect(claves).toContain("legal_privacy_assistants_basis");
    const posicionBase = claves.indexOf("legal_privacy_assistants_basis");
    expect(claves[posicionBase - 2]).toBe("legal_gdpr_art_6_1_a");
  });

  it("incluye la sección de asistentes entre las decisiones automáticas y los encargados", () => {
    const claves = clavesDeBloques(BLOQUES.privacidad);
    const titulo = claves.indexOf("legal_privacy_assistants_title", claves.indexOf("legal_privacy_automated_decisions"));
    expect(titulo).toBeGreaterThan(-1);
    for (const clave of [
      "legal_privacy_assistants_intro",
      "legal_privacy_assistants_data",
      "legal_privacy_assistants_email",
      "legal_privacy_assistants_provider",
      "legal_privacy_assistants_control",
    ]) {
      expect(claves).toContain(clave);
      expect(claves.indexOf(clave)).toBeGreaterThan(titulo);
    }
    expect(claves.indexOf("legal_privacy_processors")).toBeGreaterThan(claves.indexOf("legal_privacy_assistants_control"));
  });

  it("incluye la retención de las copias de seguridad, como la web", () => {
    expect(clavesDeBloques(BLOQUES.privacidad)).toContain("legal_privacy_retention_backups");
  });

  it("incluye el origen del alta tras el perfil, como la web", () => {
    const claves = clavesDeBloques(BLOQUES.privacidad);
    expect(claves).toContain("legal_privacy_origin");
    expect(claves).toContain("legal_privacy_origin_data");
    const posicion = claves.indexOf("legal_privacy_origin");
    expect(posicion).toBeGreaterThan(claves.indexOf("legal_privacy_profile_data"));
    expect(posicion).toBeLessThan(claves.indexOf("legal_privacy_created_content"));
  });

  it("incluye la base legal del origen con el art. 6.1.f, tras la medición web", () => {
    const claves = clavesDeBloques(BLOQUES.privacidad);
    expect(claves).toContain("legal_privacy_origin_basis");
    const posicionBase = claves.indexOf("legal_privacy_origin_basis");
    expect(claves[posicionBase - 2]).toBe("legal_gdpr_art_6_1_f");
    expect(posicionBase).toBeGreaterThan(claves.indexOf("legal_privacy_web_measure_basis"));
    expect(posicionBase).toBeLessThan(claves.indexOf("legal_privacy_ai_basis"));
  });
});

describe("cookies", () => {
  it("lista las mismas claves que la web, desde el inventario compartido", () => {
    const tabla = BLOQUES.cookies.find((bloque) => "tabla" in bloque);
    expect(tabla).toBeTruthy();
    if (!tabla || !("tabla" in tabla)) return;
    const inventario = inventarioCookies as { nombre: string; proposito: string; duracion: string; tipo?: string }[];
    expect(tabla.tabla.filas).toHaveLength(inventario.length);
    inventario.forEach((fila, i) => {
      const actual = tabla.tabla.filas[i];
      expect(actual).toBeTruthy();
      if (!actual) return;
      expect(actual[0]?.[0]).toEqual({ t: fila.nombre });
      const claves = actual.flatMap(clavesDeLinea);
      expect(claves).toContain(fila.proposito);
      expect(claves).toContain(fila.duracion);
      if (fila.tipo) expect(claves).toContain(fila.tipo);
    });
  });
});
