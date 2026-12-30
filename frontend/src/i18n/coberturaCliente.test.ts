import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { DOMAINS, MESSAGE_SCOPES, loadMessages, type Domain, type MessageScope } from "./messages";

const SRC = path.resolve(import.meta.dirname, "..");
const APP = path.join(SRC, "app");
const MSG_ES = path.resolve(SRC, "..", "..", "packages", "textos", "messages", "es");

type DynamicCall = {
  file: string;
  line: number;
  expr: string;
  templatePattern: RegExp | null;
};

type DeclBlock = {
  names: string[];
  exported: boolean;
  refs: Set<string>;
  literalKeys: Set<string>;
  dynamicCalls: DynamicCall[];
};

type FileInfo = {
  file: string;
  rel: string;
  isClient: boolean;
  imports: Array<{ target: string; bindings: Array<{ imported: string; local: string }> | "*" }>;
  reexports: Array<{ target: string; names: Array<{ exported: string; source: string }> | "*" }>;
  blocks: DeclBlock[];
  scopes: MessageScope[];
};

// Catálogo completo en español para validar patrones de plantillas y claves dinámicas auditadas.
function loadAllCatalogs(): { byDomain: Map<Domain, Set<string>>; allKeys: Set<string> } {
  const byDomain = new Map<Domain, Set<string>>();
  const allKeys = new Set<string>();
  for (const domain of DOMAINS) {
    const raw = JSON.parse(readFileSync(path.join(MSG_ES, `${domain}.json`), "utf8")) as Record<string, string>;
    const keys = new Set(Object.keys(raw));
    byDomain.set(domain, keys);
    for (const k of keys) allKeys.add(k);
  }
  return { byDomain, allKeys };
}

function walkTs(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function resolveImport(fromFile: string, spec: string, fileSet: Set<string>): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null;
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (fileSet.has(cand)) return cand;
  }
  return null;
}

function buildTemplateRegex(expr: ts.TemplateExpression): RegExp {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let pat = `^${esc(expr.head.text)}`;
  for (const span of expr.templateSpans) {
    pat += "[a-z0-9_]+" + esc(span.literal.text);
  }
  pat += "$";
  return new RegExp(pat);
}

function parseFile(file: string, fileSet: Set<string>): FileInfo {
  const code = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const rel = path.relative(SRC, file).replace(/\\/g, "/");
  const isClient = sf.statements.length > 0
    && ts.isExpressionStatement(sf.statements[0])
    && ts.isStringLiteral(sf.statements[0].expression)
    && sf.statements[0].expression.text === "use client";

  const imports: FileInfo["imports"] = [];
  const reexports: FileInfo["reexports"] = [];
  const scopes: MessageScope[] = [];
  const tVars = new Set<string>();

  // Recoge imports, re-exports, ámbitos y variables que actúan como traductor.
  function findTranslators(node: ts.Node) {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.importClause?.isTypeOnly) {
        const target = resolveImport(file, node.moduleSpecifier.text, fileSet);
        if (target) {
          const nb = node.importClause?.namedBindings;
          if (nb && ts.isNamespaceImport(nb)) {
            imports.push({ target, bindings: "*" });
          } else {
            const bindings: Array<{ imported: string; local: string }> = [];
            if (node.importClause?.name) bindings.push({ imported: "default", local: node.importClause.name.text });
            if (nb && ts.isNamedImports(nb)) {
              for (const el of nb.elements) {
                if (!el.isTypeOnly) bindings.push({ imported: (el.propertyName ?? el.name).text, local: el.name.text });
              }
            }
            imports.push({ target, bindings: bindings.length ? bindings : "*" });
          }
        }
      }
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.isTypeOnly) {
        const target = resolveImport(file, node.moduleSpecifier.text, fileSet);
        if (target) {
          if (node.exportClause && ts.isNamedExports(node.exportClause)) {
            const names = node.exportClause.elements.filter((e) => !e.isTypeOnly)
              .map((e) => ({ exported: e.name.text, source: (e.propertyName ?? e.name).text }));
            reexports.push({ target, names });
          } else {
            reexports.push({ target, names: "*" });
          }
        }
      }
    }
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        const target = resolveImport(file, node.arguments[0].text, fileSet);
        if (target) imports.push({ target, bindings: "*" });
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === "useTranslations") {
        if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) {
          tVars.add(node.parent.name.text);
        }
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === "loadMessages" && node.arguments[1] && ts.isStringLiteral(node.arguments[1])) {
        const s = node.arguments[1].text as MessageScope;
        if (s in MESSAGE_SCOPES) scopes.push(s);
      }
    }
    if (ts.isJsxOpeningLikeElement(node) && ts.isIdentifier(node.tagName) && node.tagName.text === "MensajesCliente") {
      for (const attr of node.attributes.properties) {
        if (ts.isJsxAttribute(attr) && ts.isIdentifier(attr.name) && attr.name.text === "ambito" && attr.initializer && ts.isStringLiteral(attr.initializer)) {
          const s = attr.initializer.text as MessageScope;
          if (s in MESSAGE_SCOPES) scopes.push(s);
        }
      }
    }
    if (ts.isParameter(node) && ts.isIdentifier(node.name) && node.name.text === "t" && node.type) {
      if (/useTranslations|Traduc|Translator|=>\s*string/.test(node.type.getText(sf))) tVars.add("t");
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "t" && node.type) {
      if (/TraductorCalc|Traduc|Translator/.test(node.type.getText(sf))) tVars.add("t");
    }
    ts.forEachChild(node, findTranslators);
  }
  findTranslators(sf);

  function extractLiteralOrDynamic(
    expr: ts.Expression,
    callNode: ts.CallExpression,
    literalKeys: Set<string>,
    dynamicCalls: DynamicCall[],
  ): void {
    const unwrapped = ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) ? expr.expression : expr;
    if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
      literalKeys.add(unwrapped.text);
      return;
    }
    if (ts.isConditionalExpression(unwrapped)) {
      extractLiteralOrDynamic(unwrapped.whenTrue, callNode, literalKeys, dynamicCalls);
      extractLiteralOrDynamic(unwrapped.whenFalse, callNode, literalKeys, dynamicCalls);
      return;
    }
    const line = sf.getLineAndCharacterOfPosition(callNode.getStart()).line + 1;
    const exprText = unwrapped.getText(sf).replace(/\s+/g, " ");
    const templatePattern = ts.isTemplateExpression(unwrapped) ? buildTemplateRegex(unwrapped) : null;
    dynamicCalls.push({ file: rel, line, expr: exprText, templatePattern });
  }

  function analyzeStmt(stmt: ts.Statement): Omit<DeclBlock, "names" | "exported"> {
    const refs = new Set<string>();
    const literalKeys = new Set<string>();
    const dynamicCalls: DynamicCall[] = [];
    function walk(node: ts.Node) {
      if (ts.isIdentifier(node)) refs.add(node.text);
      if (ts.isCallExpression(node) && node.arguments.length > 0) {
        let isT = false;
        if (ts.isIdentifier(node.expression) && tVars.has(node.expression.text)) isT = true;
        if (ts.isPropertyAccessExpression(node.expression)
          && ts.isIdentifier(node.expression.expression)
          && tVars.has(node.expression.expression.text)
          && ["raw", "rich", "has", "markup"].includes(node.expression.name.text)) {
          isT = true;
        }
        if (isT) {
          const arg0 = node.arguments[0];
          if (!(ts.isIdentifier(node.expression) && node.expression.text === "tRaw" && ts.isIdentifier(arg0) && arg0.text === "clave")) {
            extractLiteralOrDynamic(arg0, node, literalKeys, dynamicCalls);
          }
        }
      }
      ts.forEachChild(node, walk);
    }
    walk(stmt);
    return { refs, literalKeys, dynamicCalls };
  }

  const blocks: DeclBlock[] = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt)) {
      continue;
    }
    const mods = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    const isExport = mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false;
    const isDefault = mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ?? false;
    const names: string[] = [];
    if (isDefault) names.push("default");
    if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) {
      names.push(stmt.name.text);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) names.push(decl.name.text);
      }
    }
    blocks.push({ names, exported: isExport || isDefault, ...analyzeStmt(stmt) });
  }

  return { file, rel, isClient, imports, reexports, blocks, scopes };
}

// Claves dinámicas que no son una plantilla literal (tablas, mapas o props) auditadas explícitamente.
// Si aparece una nueva llamada dinámica no listada aquí, el test falla para forzar su revisión.
const CLAVES_DINAMICAS_AUDITADAS: Record<string, { domains?: readonly Domain[]; keys?: readonly string[] }> = {
  "app/(liga)/_ui/CabeceraPublica.tsx::m.etiqueta": {
    keys: [
      "publico_nav_inicio", "publico_nav_estrategias", "publico_nav_clasificacion",
      "publico_nav_aprender", "publico_nav_boletin", "publico_nav_criptico", "publico_nav_calculadoras",
    ],
  },
  "app/(liga)/_ui/PiePublico.tsx::e.etiqueta": {
    keys: [
      "publico_nav_inicio", "publico_nav_estrategias", "publico_nav_clasificacion", "publico_pie_privadas",
      "publico_pie_primer_mes", "publico_pie_que_es", "publico_pie_como_funciona",
      "publico_nav_boletin", "publico_nav_criptico", "publico_pie_archivo",
      "publico_calc_interes", "publico_calc_ahorro", "publico_calc_fire",
      "publico_calc_comisiones", "publico_calc_rentabilidad", "publico_calc_activos",
      "publico_pie_quienes", "publico_pie_politica",
      "publico_legal_terminos", "publico_legal_privacidad", "publico_legal_cookies", "publico_legal_aviso",
      "builder_style_calidad_titulo", "builder_style_maduros_titulo", "builder_style_dividendo_titulo",
      "builder_style_crecimiento_titulo", "builder_style_balance_titulo", "builder_style_castigadas_titulo",
      "builder_style_pequenas_titulo", "builder_style_defensivas_titulo",
    ],
  },
  "app/(liga)/_ui/PiePublico.tsx::g.clave": {
    keys: [
      "publico_pie_grupo_vennett", "publico_pie_grupo_estrategias",
      "publico_pie_grupo_aprender", "publico_pie_grupo_calculadoras",
    ],
  },
  "app/(liga)/_ui/BarraPestanas.tsx::etiquetaDe(p.clave, ruta)": {
    keys: ["common_liga", "common_privadas", "common_crear", "common_editar", "common_mias", "common_cuenta"],
  },
  "app/(liga)/_ui/Lateral.tsx::etiquetaDe(p.clave, ruta)": {
    keys: ["common_liga", "common_privadas", "common_crear", "common_editar", "common_mias", "common_cuenta"],
  },
  "app/(liga)/_crear/BloqueElige.tsx::p.texto": { domains: ["appCrear"] },
  "app/(liga)/_crear/BloqueHoyEntran.tsx::destaca": { domains: ["appCrear", "builder"] },
  "app/(liga)/_crear/FaseFirmar.tsx::f.etiqueta": { domains: ["appCrear", "builder"] },
  "app/(liga)/_crear/FaseFirmar.tsx::d.etiqueta": { domains: ["appCrear", "builder"] },
  "app/(liga)/_crear/HojaAnadir.tsx::clave": { domains: ["appCrear", "builder"] },
  "app/(liga)/_crear/HojaEmpresaEstudio.tsx::c.titulo": { domains: ["appCrear", "builder"] },
  "app/(liga)/_crear/HojaPrioridad.tsx::p.texto": { domains: ["appCrear"] },
  "app/(liga)/_crear/HojaPrioridad.tsx::nota.titulo": { domains: ["builder"] },
  "app/(liga)/_crear/HojaPrioridad.tsx::nota.ayuda": { domains: ["builder"] },
  "app/(liga)/_crear/PasosComprobacion.tsx::CLAVES_PASO[paso.tipo]": { domains: ["appCrear"] },
  "app/(liga)/cuenta/AsistentesCuenta.tsx::prov.dispKey": { domains: ["appCuenta"] },
  "app/(liga)/cuenta/AsistentesCuenta.tsx::pasoKey": { domains: ["appCuenta"] },
  "app/(liga)/cuenta/AsistentesCuenta.tsx::prov.notaKey": { domains: ["appCuenta"] },
  "app/(liga)/cuenta/HojaCuenta.tsx::TITULOS[actual]": { domains: ["account", "app"] },
  "app/(liga)/cuenta/PaginaCuenta.tsx::TITULOS[pantalla]": { domains: ["account", "app"] },
  "app/(liga)/cuenta/PlanCuentaVista.tsx::res.error": { domains: ["planes"] },
  "app/(liga)/cuenta/VerificacionCuenta.tsx::error": { domains: ["account"] },
  "app/(liga)/ficha/[id]/CarteraFicha.tsx::MOTIVOS[s.causa] ?? \"strategies_evidence_unavailable\"": { domains: ["strategies"] },
  "app/(liga)/ficha/[id]/CarteraFicha.tsx::ETIQUETA_DATO[dato]": { domains: ["appFicha", "strategies"] },
  "app/(liga)/ficha/[id]/CarteraFicha.tsx::ETIQUETA_PESO[k]": { domains: ["builder", "strategies"] },
  "app/(liga)/ficha/[id]/PorQueFicha.tsx::f.clave": { domains: ["appFicha"] },
  "app/(liga)/ficha/[id]/FichaContenido.tsx::clave": {
    keys: ["app_ficha_motivo_ofensivo", "app_ficha_motivo_suplantacion", "app_ficha_motivo_spam", "app_ficha_motivo_otro"],
  },
  "app/(liga)/_ui/GraficaRendimiento.tsx::ETIQUETAS[p]": { domains: ["strategies"] },
  "app/(liga)/_ui/GraficaRendimiento.tsx::ETIQUETA[p]": { domains: ["strategies"] },
  "app/(liga)/_ui/GraficaRendimiento.tsx::ETIQUETA_ARIA[p]": { domains: ["strategies"] },
  "app/(liga)/mias/EmpresaSeguimiento.tsx::ETIQUETA_CAMBIO[periodo]": {
    keys: [
      "strategies_period_1d", "strategies_period_1s", "strategies_period_1m",
      "strategies_period_1a", "strategies_period_5a", "seguimiento_emp_periodo_total",
    ],
  },
  "app/(liga)/ficha/[id]/HojaEmpresa.tsx::claveTexto": { domains: ["builder", "strategies"] },
  "app/(liga)/ficha/[id]/MetodologiaFicha.tsx::ETIQUETA_PESO[k]": { domains: ["builder", "strategies"] },
  "app/(liga)/ficha/[id]/ResultadosFicha.tsx::ETIQUETA_DATO[dato]": { domains: ["appFicha", "strategies"] },
  "app/(liga)/ficha/[id]/ResultadosFicha.tsx::c.clave": { keys: ["app_ficha_esta_semana", "app_ficha_semana_cerrada"] },
  "app/(liga)/liga/ListaRanking.tsx::clave": { domains: ["common", "league", "strategies"] },
  "app/(liga)/liga/page.tsx::key": { domains: ["league"] },
  "app/(liga)/mias/page.tsx::clave": { domains: ["appMias"] },
  "app/(liga)/mias/page.tsx::FILTRO_VACIO[filtro][0]": { domains: ["appMias"] },
};

describe("Segmentación y cobertura estática de mensajes i18n en cliente", () => {
  const { byDomain, allKeys } = loadAllCatalogs();
  const allFiles = walkTs(SRC);
  const fileSet = new Set(allFiles);
  const parsed = new Map<string, FileInfo>(allFiles.map((f) => [f, parseFile(f, fileSet)]));

  // Recolecta bloques cliente alcanzables por símbolo exportado (evita arrastrar exports hermanos o barrels no usados).
  function collectClientUsages(entryFile: string): Array<{ rel: string; literalKeys: Set<string>; dynamicCalls: DynamicCall[] }> {
    const visited = new Set<string>();
    const usages: Array<{ rel: string; literalKeys: Set<string>; dynamicCalls: DynamicCall[] }> = [];

    function walk(f: string, names: string[] | "*", inClient: boolean) {
      const info = parsed.get(f);
      if (!info) return;
      const nowClient = inClient || info.isClient;
      const visitKey = `${f}::${nowClient ? "C" : "S"}::${names === "*" ? "*" : [...names].sort().join(",")}`;
      if (visited.has(visitKey)) return;
      visited.add(visitKey);

      // Selecciona bloques semilla según los símbolos pedidos y cierra transitivamente por referencias locales.
      const reachableBlocks = new Set<DeclBlock>();
      const queue: DeclBlock[] = [];
      for (const b of info.blocks) {
        const matchesSeed = names === "*"
          ? true
          : b.names.length === 0 || (b.exported && b.names.some((n) => names.includes(n)));
        if (matchesSeed) {
          reachableBlocks.add(b);
          queue.push(b);
        }
      }
      const reachableIds = new Set<string>();
      while (queue.length > 0) {
        const cur = queue.pop()!;
        for (const id of cur.refs) reachableIds.add(id);
        for (const other of info.blocks) {
          if (reachableBlocks.has(other)) continue;
          if (other.names.some((n) => cur.refs.has(n))) {
            reachableBlocks.add(other);
            queue.push(other);
          }
        }
      }

      if (nowClient) {
        const literalKeys = new Set<string>();
        const dynamicCalls: DynamicCall[] = [];
        for (const b of reachableBlocks) {
          for (const k of b.literalKeys) literalKeys.add(k);
          for (const d of b.dynamicCalls) dynamicCalls.push(d);
        }
        if (literalKeys.size > 0 || dynamicCalls.length > 0) {
          usages.push({ rel: info.rel, literalKeys, dynamicCalls });
        }
      }

      for (const imp of info.imports) {
        if (imp.bindings === "*") {
          walk(imp.target, "*", nowClient);
        } else {
          const needed = imp.bindings.filter((b) => reachableIds.has(b.local)).map((b) => b.imported);
          if (needed.length > 0) walk(imp.target, needed, nowClient);
        }
      }
      for (const exp of info.reexports) {
        if (exp.names === "*") {
          if (names === "*") {
            walk(exp.target, "*", nowClient);
          } else {
            // Re-export estrella: comprueba si el destino exporta alguno de los símbolos pedidos.
            const targetInfo = parsed.get(exp.target);
            if (!targetInfo) continue;
            const targetExports = new Set(targetInfo.blocks.filter((b) => b.exported).flatMap((b) => b.names));
            const matching = names.filter((n) => targetExports.has(n));
            if (matching.length > 0) walk(exp.target, matching, nowClient);
            else if (targetInfo.reexports.length > 0) walk(exp.target, names, nowClient);
          }
        } else if (names === "*") {
          walk(exp.target, exp.names.map((e) => e.source), nowClient);
        } else {
          const needed = exp.names.filter((e) => names.includes(e.exported)).map((e) => e.source);
          if (needed.length > 0) walk(exp.target, needed, nowClient);
        }
      }
    }

    walk(entryFile, ["default"], false);
    return usages;
  }

  function layoutChain(pageFile: string): string[] {
    const layouts: string[] = [];
    let dir = path.dirname(pageFile);
    while (dir.startsWith(APP)) {
      const candidate = path.join(dir, "layout.tsx");
      if (fileSet.has(candidate)) layouts.unshift(candidate);
      if (dir === APP) break;
      dir = path.dirname(dir);
    }
    return layouts;
  }

  it("todos los ámbitos definidos cargan en es y en con las mismas claves y sin duplicados", async () => {
    for (const scope of Object.keys(MESSAGE_SCOPES) as MessageScope[]) {
      const [es, en] = await Promise.all([loadMessages("es", scope), loadMessages("en", scope)]);
      expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
      expect(Object.keys(es).length).toBeGreaterThan(0);
    }
  });

  it("el layout raíz solo carga el ámbito shell y no lee headers ni pinta data-idioma-dispositivo", () => {
    const rootLayout = readFileSync(path.join(APP, "layout.tsx"), "utf8");
    expect(rootLayout).toContain('loadMessages(locale, "shell")');
    expect(rootLayout).not.toContain("data-idioma-dispositivo");
    expect(rootLayout).not.toContain("next/headers");
    expect(rootLayout).not.toContain("acceptLanguage");
  });

  it("las páginas SSR puras no añaden ningún ámbito extra sobre shell", () => {
    const puras = [
      "app/(liga)/estrategias/page.tsx",
      "app/(liga)/como-funciona/page.tsx",
      "app/(liga)/quienes-somos/page.tsx",
      "app/(liga)/politica-editorial/page.tsx",
      "app/(liga)/contacto/page.tsx",
      "app/(liga)/legal/aviso/page.tsx",
      "app/(liga)/legal/privacidad/page.tsx",
      "app/(liga)/legal/terminos/page.tsx",
      "app/(liga)/legal/cookies/page.tsx",
      "app/(liga)/legal/borrar-cuenta/page.tsx",
      "app/(blog)/blog/page.tsx",
      "app/(blog)/blog/[slug]/page.tsx",
      "app/(criptico)/criptico/page.tsx",
    ];
    for (const rel of puras) {
      const full = path.join(SRC, rel);
      const chain = [...layoutChain(full), full];
      const scopes = chain.flatMap((f) => parsed.get(f)!.scopes);
      expect(scopes, rel).toEqual(["shell"]);
    }
  });

  it("toda clave literal y dinámica de cada componente cliente existe en el ámbito de todas las rutas que lo montan", async () => {
    const scopeKeysCache = new Map<MessageScope, Set<string>>();
    for (const scope of Object.keys(MESSAGE_SCOPES) as MessageScope[]) {
      const msgs = await loadMessages("es", scope);
      scopeKeysCache.set(scope, new Set(Object.keys(msgs)));
    }

    const publicPages = allFiles.filter((f) => {
      const rel = path.relative(SRC, f).replace(/\\/g, "/");
      return rel.startsWith("app/") && !rel.startsWith("app/(admin)/") && /\/(page|error|not-found)\.tsx$/.test(rel);
    }).sort();

    const failures: string[] = [];

    for (const pageFile of publicPages) {
      const pageRel = path.relative(SRC, pageFile).replace(/\\/g, "/");
      const chain = [...layoutChain(pageFile), pageFile];
      const activeScopes = chain.flatMap((f) => parsed.get(f)!.scopes);
      const available = new Set<string>();
      for (const s of activeScopes) {
        for (const k of scopeKeysCache.get(s)!) available.add(k);
      }

      const usages = chain.flatMap((entry) => collectClientUsages(entry));

      for (const info of usages) {
        // (criptico) traduce con createTranslator propio alimentado por props servidor, no por NextIntlClientProvider.
        if (info.rel.startsWith("app/(criptico)/")) continue;

        for (const key of info.literalKeys) {
          if (!available.has(key)) {
            failures.push(`[literal] ${pageRel} (${activeScopes.join("+")}) -> ${info.rel} usa "${key}" ausente`);
          }
        }

        for (const dyn of info.dynamicCalls) {
          if (dyn.templatePattern) {
            const matched = [...allKeys].filter((k) => dyn.templatePattern!.test(k));
            if (matched.length === 0) {
              failures.push(`[template vacío] ${pageRel} -> ${dyn.file}:${dyn.line} t(${dyn.expr}) no casa con ninguna clave`);
            }
            for (const key of matched) {
              if (!available.has(key)) {
                failures.push(`[template] ${pageRel} (${activeScopes.join("+")}) -> ${dyn.file}:${dyn.line} t(${dyn.expr}) necesita "${key}"`);
              }
            }
            continue;
          }

          const auditId = `${dyn.file}::${dyn.expr}`;
          const audited = CLAVES_DINAMICAS_AUDITADAS[auditId];
          if (!audited) {
            failures.push(`[dinámica sin auditar] ${pageRel} -> ${dyn.file}:${dyn.line} t(${dyn.expr})`);
            continue;
          }
          for (const k of audited.keys ?? []) {
            if (!available.has(k)) {
              failures.push(`[dinámica clave] ${pageRel} (${activeScopes.join("+")}) -> ${auditId} necesita "${k}"`);
            }
          }
          for (const dom of audited.domains ?? []) {
            for (const k of byDomain.get(dom) ?? []) {
              if (!available.has(k)) {
                failures.push(`[dinámica dominio ${dom}] ${pageRel} (${activeScopes.join("+")}) -> ${auditId} necesita "${k}"`);
                break;
              }
            }
          }
        }
      }
    }

    expect(failures, failures.join("\n")).toEqual([]);
  });
});
