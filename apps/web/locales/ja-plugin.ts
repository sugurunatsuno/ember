import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { Plugin } from "vite";

interface LocaleDictionary {
  messages: Record<string, string>;
  templates: Record<string, string>;
}

const DICTIONARY_PATH = path.resolve(import.meta.dirname, "ja.json");

const LABEL_FIELDS = new Set([
  "aria-label",
  "aria-description",
  "title",
  "label",
  "placeholder",
  "alt",
  "heading",
  "description",
  "tooltip",
  "message",
  "hint",
  "summary",
  "confirmLabel",
  "cancelLabel",
  "actionLabel",
  "empty",
  "subtitle",
  "text",
  "usage",
  "caption",
  "action",
  "group",
  "name",
]);

const UNSAFE_JSX_ATTRS = new Set([
  "className",
  "class",
  "id",
  "href",
  "src",
  "type",
  "role",
  "slot",
  "key",
  "htmlFor",
  "for",
  "autoComplete",
  "accept",
  "variant",
  "size",
  "side",
  "align",
  "dir",
  "lang",
  "rel",
  "target",
  "method",
  "encType",
  "inputMode",
  "enterKeyHint",
  "strokeLinecap",
  "strokeLinejoin",
  "fill",
  "stroke",
  "viewBox",
  "xmlns",
  "d",
  "aria-live",
  "aria-current",
  "aria-haspopup",
  "aria-autocomplete",
  "aria-controls",
  "aria-describedby",
  "aria-labelledby",
  "aria-owns",
  "aria-activedescendant",
  "aria-orientation",
  "aria-sort",
  "aria-invalid",
]);

const UNSAFE_CALL_RE =
  /\b(querySelector|querySelectorAll|getElementById|getAttribute|setAttribute|removeAttribute|addEventListener|removeEventListener|getItem|setItem|removeItem|matchMedia|closest|matches|createElement|includes|startsWith|endsWith|split|join|replace|replaceAll|indexOf|fetch|navigate|new URL|RegExp|console\.)/;

const LABEL_TS_FILES = new Set([
  "/lib/involvement.ts",
  "/lib/slash-commands.ts",
  "/lib/notifications-pause.ts",
  "/lib/formatting.ts",
  "/lib/keyboard.ts",
  "/lib/schedule-times.ts",
  "/lib/messages.ts",
  "/lib/push.ts",
  "/lib/search.ts",
  "/lib/hang-chat.ts",
  "/lib/hang-devices.ts",
  "/lib/api.ts",
  "/lib/theme.ts",
  "/hooks/use-slash-commands.ts",
  "/hooks/use-thread-follows.ts",
  "/hooks/use-shared-order.ts",
  "/hooks/use-star-order.ts",
]);

const RETURN_TRANSLATE_FILES = new Set(["/lib/schedule-times.ts", "/lib/messages.ts", "/lib/notifications-pause.ts"]);

function loadDictionary(): LocaleDictionary {
  return JSON.parse(readFileSync(DICTIONARY_PATH, "utf8")) as LocaleDictionary;
}

function isTargetFile(id: string): boolean {
  const clean = id.split("?")[0]!.replaceAll("\\", "/");
  if (!clean.includes("/apps/web/src/")) return false;
  if (clean.includes("/icons/") || clean.includes("/__mocks__/")) return false;
  if (clean.endsWith(".test.ts") || clean.endsWith(".test.tsx")) return false;
  if (clean.endsWith(".tsx")) return true;
  for (const suffix of LABEL_TS_FILES) {
    if (clean.endsWith(suffix)) return true;
  }
  return false;
}

function allowsReturnTranslation(id: string): boolean {
  const clean = id.split("?")[0]!.replaceAll("\\", "/");
  for (const suffix of RETURN_TRANSLATE_FILES) {
    if (clean.endsWith(suffix)) return true;
  }
  return false;
}

/** Checks if a string/template inside a `.tsx` file sits in a non-UI technical position. */
function isUnsafeTsxContext(node: ts.Node): boolean {
  let cur: ts.Node = node;
  while (cur.parent) {
    const p = cur.parent;
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isTypeNode(p)) {
      return true;
    }
    if (ts.isPropertyAssignment(p) && p.name === cur) return true;
    if (ts.isCaseClause(p) && p.expression === cur) return true;
    if (
      ts.isBinaryExpression(p) &&
      (p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
        p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken ||
        p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    ) {
      return true;
    }
    if (ts.isJsxAttribute(p)) {
      const attrName = p.name.getText();
      if (UNSAFE_JSX_ATTRS.has(attrName) || attrName.startsWith("data-")) return true;
      if (attrName === "name") {
        const jsxEl = p.parent?.parent;
        if (jsxEl && (ts.isJsxOpeningElement(jsxEl) || ts.isJsxSelfClosingElement(jsxEl))) {
          if (/^[a-z]/.test(jsxEl.tagName.getText())) return true;
        }
      }
      return false;
    }
    if (ts.isCallExpression(p) && UNSAFE_CALL_RE.test(p.expression.getText())) {
      return true;
    }
    if (ts.isElementAccessExpression(p) && p.argumentExpression === cur) return true;
    cur = p;
  }
  return false;
}

function isLabelContext(node: ts.Node, allowReturn: boolean): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent)) {
    const key = parent.name.getText().replace(/^["']|["']$/g, "");
    if (LABEL_FIELDS.has(key) || /Label$|Title$|Heading$|Placeholder$/.test(key)) return true;
    const gp = parent.parent?.parent;
    if (gp && ts.isVariableDeclaration(gp) && /_(LABELS|NAMES|TITLES|DESCRIPTIONS|TEXT|MESSAGES|CHOICES|OPTIONS|NOTES)$/i.test(gp.name.getText())) {
      return true;
    }
    return false;
  }
  if (ts.isJsxExpression(parent)) {
    const gp = parent.parent;
    if (!gp || !ts.isJsxAttribute(gp)) return true;
    const key = gp.name.getText();
    return LABEL_FIELDS.has(key) || /Label$|Title$|Heading$|Placeholder$/.test(key);
  }
  if (ts.isConditionalExpression(parent) && parent.condition !== node) {
    return isLabelContext(parent, allowReturn);
  }
  if (ts.isParenthesizedExpression(parent) || ts.isArrayLiteralExpression(parent)) {
    return isLabelContext(parent, allowReturn);
  }
  if (ts.isReturnStatement(parent) && allowReturn) {
    return true;
  }
  if (ts.isCallExpression(parent)) {
    const fn = parent.expression.getText();
    return ["confirm", "alert", "useTitle", "setError", "flash"].includes(fn);
  }
  if (ts.isVariableDeclaration(parent)) {
    const nm = parent.name.getText();
    return /label|placeholder|title|subtitle|question|facts|message|notice|^CONFIRM_|^EMPTY_|^DEFAULT_|^STALE_|^HANG_CHAT$/i.test(nm);
  }
  return false;
}

function escapeTemplateChunk(text: string): string {
  return text.replaceAll("\\", "\\\\").replaceAll("`", "\\`").replaceAll("${", "\\${");
}

function renderTemplate(pattern: string, exprSources: string[]): string {
  let out = "`";
  let cursor = 0;
  const re = /\{(\d+)\}/g;
  for (const match of pattern.matchAll(re)) {
    const index = match.index!;
    const slot = Number(match[1]);
    out += escapeTemplateChunk(pattern.slice(cursor, index));
    out += `\${${exprSources[slot] ?? ""}}`;
    cursor = index + match[0].length;
  }
  out += escapeTemplateChunk(pattern.slice(cursor));
  out += "`";
  return out;
}

/**
 * Pure AST transform for Ember UI localization.
 * Leaves upstream component files untouched so merging upstream updates stays conflict-free.
 */
export function transformSourceToJapanese(source: string, id: string, dict: LocaleDictionary): string {
  const isTsx = id.split("?")[0]!.endsWith(".tsx");
  const allowReturn = allowsReturnTranslation(id);
  const sf = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true, isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const changes: Array<{ start: number; end: number; value: string }> = [];

  const canTranslateValue = (node: ts.Node) => (isTsx ? !isUnsafeTsxContext(node) : isLabelContext(node, allowReturn));

  function visit(node: ts.Node) {
    if (ts.isJsxText(node)) {
      const normalized = node.text.replace(/\s+/g, " ").trim();
      const translated = normalized ? dict.messages[normalized] : undefined;
      if (translated) {
        const leading = /^\s*/.exec(node.text)?.[0] ?? "";
        const trailing = /\s*$/.exec(node.text)?.[0] ?? "";
        changes.push({ start: node.pos, end: node.end, value: `${leading}${translated}${trailing}` });
      }
      return;
    }

    if (ts.isTemplateExpression(node) && canTranslateValue(node)) {
      const key = node.head.text + node.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join("");
      const pattern = dict.templates[key];
      if (pattern) {
        const exprs = node.templateSpans.map((span) => {
          const rawExpr = source.slice(span.expression.getStart(sf), span.expression.getEnd());
          return transformSourceToJapanese(rawExpr, id, dict);
        });
        changes.push({ start: node.getStart(sf), end: node.end, value: renderTemplate(pattern, exprs) });
        return;
      }
    }

    if (ts.isStringLiteral(node) && canTranslateValue(node)) {
      const translated = dict.messages[node.text];
      if (translated) {
        changes.push({ start: node.getStart(sf), end: node.end, value: JSON.stringify(translated) });
        return;
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  if (changes.length === 0) return source;

  changes.sort((a, b) => b.start - a.start);
  let out = source;
  let lastStart = Infinity;
  for (const { start, end, value } of changes) {
    if (end > lastStart) continue;
    out = out.slice(0, start) + value + out.slice(end);
    lastStart = start;
  }
  return out;
}

/**
 * Vite plugin that localizes Ember's UI into Japanese at build/dev time.
 * Automatically disabled during `vitest` (`mode === "test"`) or when `EMBER_LOCALE=en`.
 */
export function japaneseUi(): Plugin {
  let dict: LocaleDictionary | undefined;
  const getDict = () => (dict ??= loadDictionary());

  return {
    name: "ember-japanese-ui",
    enforce: "pre",
    apply: (_, env) => env.mode !== "test" && process.env.EMBER_LOCALE !== "en",
    configureServer(server) {
      server.watcher.add(DICTIONARY_PATH);
      server.watcher.on("change", (changed) => {
        if (path.resolve(changed) !== DICTIONARY_PATH) return;
        dict = undefined;
        server.moduleGraph.invalidateAll();
        server.ws.send({ type: "full-reload" });
      });
    },
    transformIndexHtml: (html) => html.replace('lang="en"', 'lang="ja"'),
    transform(source, id) {
      if (!isTargetFile(id)) return;
      this.addWatchFile(DICTIONARY_PATH);
      const next = transformSourceToJapanese(source, id, getDict());
      if (next === source) return;
      return { code: next, map: null };
    },
  };
}
