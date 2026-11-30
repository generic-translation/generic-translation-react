import { cloneElement, createElement, Fragment, type ReactElement, type ReactNode } from "react";
import {
  formatCurrency,
  formatDateTime,
  formatMessage,
  formatNum,
  hashSourceSync,
  isSameLanguage,
  messagesCompatible,
  parseMessage,
  renderMessage,
  requiresTranslation,
  serializeJsx,
  type MessageNode,
} from "@generic-translation/core";
import { devError, devWarn } from "./env";
import { toJsxNodes, type Slots } from "./jsx";

export interface MissingEntry {
  source: string;
  context?: string;
  hash: string;
}

/** Everything the translation pipeline needs to know about "where we are". */
export interface TranslateEnv {
  locale: string;
  defaultLocale: string;
  translations?: Record<string, string>;
  /** Called (possibly during render) for strings that have no translation in the current locale. */
  onMissing?: (entry: MissingEntry) => void;
}

// ---------------------------------------------------------------------------
// small bounded caches
// ---------------------------------------------------------------------------

const CACHE_LIMIT = 5000;
const hashCache = new Map<string, string>();
const compatCache = new Map<string, boolean>();
const astCache = new Map<string, MessageNode[]>();

function remember<V>(cache: Map<string, V>, key: string, compute: () => V): V {
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const value = compute();
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, value);
  return value;
}

/** Hash of an ICU source message (+ optional context), as used for translation-map keys. */
export function hashMessage(source: string, context?: string): string {
  return remember(hashCache, `${context ?? ""}\u0000${source}`, () =>
    hashSourceSync(context ? { source, context } : { source }),
  );
}

function isUsable(source: string, translation: string): boolean {
  if (translation === source) return true;
  return remember(compatCache, `${source}\u0000${translation}`, () => {
    const result = messagesCompatible(source, translation);
    if (!result.ok) {
      devWarn(`ignoring an incompatible translation of "${source}": ${result.problems.join("; ")}`);
    }
    return result.ok;
  });
}

/** Locales used to format the *source* message: the current locale only if it is the same language. */
function sourceLocales(env: TranslateEnv): string[] {
  return safeSameLanguage(env.locale, env.defaultLocale) && env.locale !== env.defaultLocale
    ? [env.locale, env.defaultLocale]
    : [env.defaultLocale];
}

function safeSameLanguage(a: string, b: string): boolean {
  try {
    return isSameLanguage(a, b);
  } catch {
    return a === b;
  }
}

function needsTranslation(env: TranslateEnv): boolean {
  try {
    return requiresTranslation(env.defaultLocale, env.locale);
  } catch {
    return env.locale !== env.defaultLocale;
  }
}

// ---------------------------------------------------------------------------
// JSX
// ---------------------------------------------------------------------------

const PREFORMATTED = "\u0001fmt";

/** Swap number/date/time placeholders of variables that carry custom Intl options for plain arguments. */
function rewriteFormatted(nodes: MessageNode[], names: Set<string>): MessageNode[] {
  return nodes.map((node): MessageNode => {
    switch (node.type) {
      case "number":
      case "date":
      case "time":
        return names.has(node.name) ? { type: "argument", name: node.name + PREFORMATTED } : node;
      case "tag":
        return { ...node, children: rewriteFormatted(node.children, names) };
      case "plural":
      case "selectordinal":
      case "select": {
        const options: Record<string, MessageNode[]> = {};
        for (const key of Object.keys(node.options)) options[key] = rewriteFormatted(node.options[key]!, names);
        return { ...node, options };
      }
      default:
        return node;
    }
  });
}

function formatWithOptions(slot: Slots["vars"][string], locales: string[]): string {
  const options = { ...(slot.options ?? {}), locales } as Record<string, unknown> & { locales: string[] };
  if (slot.kind === "datetime") return formatDateTime(slot.value as Date | number | string, options);
  if (slot.kind === "currency") return formatCurrency(Number(slot.value), slot.currency ?? "USD", options);
  return formatNum(Number(slot.value), options);
}

/** Render an ICU message back into React nodes using the slots captured from the original children. */
export function renderWithSlots(message: string, slots: Slots, locales: string[]): ReactNode {
  const values: Record<string, unknown> = {};
  const preformatted = new Set<string>();
  for (const name of Object.keys(slots.vars)) {
    const slot = slots.vars[name]!;
    // `undefined` would make the formatter print the placeholder; an empty <Var> renders nothing.
    values[name] = slot.value === undefined ? null : slot.value;
    if (slot.options && slot.value !== undefined && slot.value !== null) {
      try {
        values[name + PREFORMATTED] = formatWithOptions(slot, locales);
        preformatted.add(name);
      } catch {
        // Bad Intl options: fall back to the message's own formatting.
      }
    }
  }

  let input: string | MessageNode[] = message;
  if (preformatted.size > 0) {
    const ast = remember(astCache, message, () => parseMessage(message));
    input = rewriteFormatted(ast, preformatted);
  }

  const parts = renderMessage<ReactNode>(input, values, {
    locales,
    tag: (name, children) => {
      const index = /^\d+$/.test(name) ? Number(name) : -1;
      const element = slots.elements[index] as ReactElement | undefined;
      if (!element) return createElement(Fragment, null, ...children);
      if (!slots.hasChildren[index] && children.length === 0) return cloneElement(element);
      return cloneElement(element, undefined, ...(children.length ? children : [null]));
    },
  });
  if (parts.length === 0) return null;
  if (parts.length === 1 && typeof parts[0] === "string") return parts[0];
  return createElement(Fragment, null, ...parts);
}

export interface SerializedChildren {
  message: string;
  hash: string;
  slots: Slots;
}

/** Children of `<T>` -> ICU message + hash, or `null` (with a dev-mode console error) when they cannot be serialized. */
export function serializeChildren(children: ReactNode, context?: string): SerializedChildren | null {
  const converted = toJsxNodes(children);
  if (converted.problems.length > 0) {
    devError(
      `<T> cannot be translated: ${converted.problems.join("; ")}. Rendering the source content untranslated.`,
    );
    return null;
  }
  try {
    const { message } = serializeJsx(converted.nodes);
    return { message, hash: hashMessage(message, context), slots: converted.slots };
  } catch (error) {
    devError(`<T> cannot be translated: ${(error as Error).message}. Rendering the source content untranslated.`);
    return null;
  }
}

/** Render a serialized `<T>` with an explicit translation (or the source when `translation` is undefined/unusable). */
export function renderSerialized(
  serialized: SerializedChildren,
  translation: string | undefined,
  env: TranslateEnv,
  fallback: ReactNode,
): ReactNode {
  const { message, slots } = serialized;
  if (translation !== undefined && isUsable(message, translation)) {
    try {
      return renderWithSlots(translation, slots, [env.locale, env.defaultLocale]);
    } catch (error) {
      devWarn(`failed to render the translation of "${message}": ${(error as Error).message}`);
    }
  }
  try {
    return renderWithSlots(message, slots, sourceLocales(env));
  } catch {
    return fallback;
  }
}

/** The whole `<T>` pipeline: serialize, look up by hash, render translated or source. */
export function translateJsx(children: ReactNode, context: string | undefined, env: TranslateEnv): ReactNode {
  const serialized = serializeChildren(children, context);
  if (!serialized) return children;
  const translation = env.translations?.[serialized.hash];
  if (translation === undefined && env.onMissing && needsTranslation(env)) {
    env.onMissing({ source: serialized.message, context, hash: serialized.hash });
  }
  return renderSerialized(serialized, translation, env, children);
}

// ---------------------------------------------------------------------------
// strings
// ---------------------------------------------------------------------------

export type MessageValues = Record<string, unknown> & { $context?: string; $id?: string };

function splitValues(values: MessageValues | undefined): { context?: string; rest: Record<string, unknown> } {
  if (!values) return { rest: {} };
  const { $context, $id: _id, ...rest } = values;
  return { context: typeof $context === "string" && $context ? $context : undefined, rest };
}

function formatSource(source: string, values: Record<string, unknown>, env: TranslateEnv): string {
  try {
    return formatMessage(source, values, { locales: sourceLocales(env) });
  } catch (error) {
    devError(`invalid ICU message "${source}": ${(error as Error).message}`);
    return source;
  }
}

/** Translate + format one ICU string. Never throws; falls back to the formatted source, then the raw source. */
export function translateString(
  source: string,
  values: Record<string, unknown>,
  context: string | undefined,
  env: TranslateEnv,
): string {
  const hash = hashMessage(source, context);
  const translation = env.translations?.[hash];
  if (translation === undefined) {
    if (env.onMissing && needsTranslation(env)) env.onMissing({ source, context, hash });
  } else if (isUsable(source, translation)) {
    try {
      return formatMessage(translation, values, { locales: [env.locale, env.defaultLocale] });
    } catch (error) {
      devWarn(`failed to format the translation of "${source}": ${(error as Error).message}`);
    }
  }
  return formatSource(source, values, env);
}

export type TranslateFunction = (message: string, values?: MessageValues) => string;

/** Build the `t()` function returned by `useGenericTranslation()` / `getGenericTranslation()`. */
export function createT(env: TranslateEnv): TranslateFunction {
  return (message, values) => {
    if (typeof message !== "string") return String(message ?? "");
    const { context, rest } = splitValues(values);
    return translateString(message, rest, context, env);
  };
}

// ---------------------------------------------------------------------------
// dictionaries
// ---------------------------------------------------------------------------

/**
 * `"message"` or `["message", { context }]`. Typed loosely (an array of both) so that a
 * dictionary imported from a `.json` file is accepted as is.
 */
export type DictionaryLeaf = string | readonly (string | { context?: string })[];
export interface Dictionary {
  [key: string]: DictionaryLeaf | Dictionary;
}
export interface FlatDictionaryEntry {
  source: string;
  context?: string;
}
export type FlatDictionary = Record<string, FlatDictionaryEntry>;

/** Flatten a nested dictionary into `{ "dot.path": { source, context } }`. */
export function flattenDictionary(dictionary: Dictionary | undefined | null): FlatDictionary {
  const flat: FlatDictionary = {};
  const visit = (node: unknown, path: string) => {
    if (typeof node === "string") {
      flat[path] = { source: node };
    } else if (Array.isArray(node)) {
      if (typeof node[0] === "string") {
        const meta = node[1] as { context?: unknown } | undefined;
        flat[path] = {
          source: node[0],
          ...(meta && typeof meta.context === "string" && meta.context ? { context: meta.context } : {}),
        };
      }
    } else if (node && typeof node === "object") {
      for (const key of Object.keys(node)) visit((node as Record<string, unknown>)[key], path ? `${path}.${key}` : key);
    }
  };
  visit(dictionary ?? {}, "");
  return flat;
}

export type DictionaryFunction = (id: string, values?: Record<string, unknown>) => string;

/** Build the `d()` function returned by `useDictionary()` / `getDictionary()`. */
export function createD(flat: FlatDictionary, env: TranslateEnv): DictionaryFunction {
  return (id, values) => {
    const entry = Object.prototype.hasOwnProperty.call(flat, id) ? flat[id] : undefined;
    if (!entry) {
      devWarn(`dictionary entry "${id}" does not exist`);
      return id;
    }
    return translateString(entry.source, values ?? {}, entry.context, env);
  };
}
