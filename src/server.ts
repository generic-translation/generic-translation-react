import * as React from "react";
import type { ReactNode } from "react";
import {
  DEFAULT_SOURCE_LOCALE,
  determineLocale,
  formatMessage,
  GenericTranslation,
  requiresTranslation,
  standardizeLocale,
  type DataFormat,
} from "@generic-translation/core";
import { createComponents } from "./internal/components";
import { devWarn, isDev, logOnce } from "./internal/env";
import { allLocales } from "./internal/routing";
import {
  createD,
  createT,
  flattenDictionary,
  hashMessage,
  renderSerialized,
  serializeChildren,
  translateJsx,
  type Dictionary,
  type DictionaryFunction,
  type TranslateEnv,
  type TranslateFunction,
} from "./internal/translate";

export type TranslationMap = Record<string, string>;

// ---------------------------------------------------------------------------
// configuration
// ---------------------------------------------------------------------------

export interface GenericTranslationServerConfig {
  projectId?: string;
  /** Defaults to `GENERIC_TRANSLATION_API_KEY`. Only ever read on the server. */
  apiKey?: string;
  baseUrl?: string;
  defaultLocale?: string;
  locales?: string[];
  /** Custom loader for a locale's translation map. Takes precedence over local files and the CDN. */
  loadTranslations?: (locale: string) => Promise<TranslationMap>;
  /** Directory (relative to the working directory) holding `{locale}.json` files. Default `public/_generic-translation`. */
  translationsDir?: string;
  /** Dictionary for `getDictionary()`. Defaults to the JSON file named by `GENERIC_TRANSLATION_DICTIONARY_PATH`. */
  dictionary?: Dictionary;
  /** How long loaded translation maps are reused, in ms. Default 60 000 (0 in development). */
  cacheTtlMs?: number;
}

export interface ResolvedServerConfig extends GenericTranslationServerConfig {
  defaultLocale: string;
  locales: string[];
}

let userConfig: GenericTranslationServerConfig = {};

// Each variable is read with a literal `process.env.NAME` so bundlers can inline it.
function read(get: () => string | undefined): string | undefined {
  try {
    return get() || undefined;
  } catch {
    return undefined;
  }
}

function envConfig(): GenericTranslationServerConfig {
  const locales = read(() => process.env.NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALES) ?? read(() => process.env.GENERIC_TRANSLATION_LOCALES);
  return {
    projectId: read(() => process.env.GENERIC_TRANSLATION_PROJECT_ID) ?? read(() => process.env.NEXT_PUBLIC_GENERIC_TRANSLATION_PROJECT_ID),
    apiKey: read(() => process.env.GENERIC_TRANSLATION_API_KEY),
    baseUrl: read(() => process.env.GENERIC_TRANSLATION_API_URL) ?? read(() => process.env.NEXT_PUBLIC_GENERIC_TRANSLATION_BASE_URL),
    defaultLocale:
      read(() => process.env.NEXT_PUBLIC_GENERIC_TRANSLATION_DEFAULT_LOCALE) ?? read(() => process.env.GENERIC_TRANSLATION_DEFAULT_LOCALE),
    locales: locales ? locales.split(",").map((locale) => locale.trim()).filter(Boolean) : undefined,
  };
}

/** Set server-side options once at startup (anything omitted falls back to environment variables). */
export function configureGenericTranslation(config: GenericTranslationServerConfig): void {
  userConfig = { ...userConfig, ...config };
  translationCache.clear();
  dictionaryCache = undefined;
}

/** The effective server configuration: `configureGenericTranslation()` values over environment variables. */
export function getGenericTranslationConfig(): ResolvedServerConfig {
  const env = envConfig();
  const merged: GenericTranslationServerConfig = { ...env };
  for (const key of Object.keys(userConfig) as (keyof GenericTranslationServerConfig)[]) {
    if (userConfig[key] !== undefined) (merged as Record<string, unknown>)[key] = userConfig[key];
  }
  const defaultLocale = merged.defaultLocale ?? DEFAULT_SOURCE_LOCALE;
  return { ...merged, defaultLocale, locales: allLocales(defaultLocale, merged.locales) };
}

// ---------------------------------------------------------------------------
// request-scoped locale
// ---------------------------------------------------------------------------

interface RequestStore {
  locale?: string;
}

const reactCache = (React as unknown as { cache?: <F extends (...args: never[]) => unknown>(fn: F) => F }).cache;
const scopedStore: () => RequestStore = typeof reactCache === "function" ? reactCache(() => ({})) : () => globalStore;
const globalStore: RequestStore = {};

/**
 * `React.cache` only memoizes inside a Server Components render. Outside of one (plain
 * `renderToString`, scripts, tests) two calls give two objects; fall back to a module-level store.
 */
function store(): RequestStore {
  const first = scopedStore();
  return first === scopedStore() ? first : globalStore;
}

type LocaleResolver = () => string | undefined | Promise<string | undefined>;
let localeResolver: LocaleResolver | undefined;

/**
 * Plug in a framework-specific way to find the request locale (headers, cookies…).
 * `@generic-translation/react/next` registers one automatically.
 */
export function registerLocaleResolver(resolver: LocaleResolver | undefined): void {
  localeResolver = resolver;
}

function normalize(locale: string, config: ResolvedServerConfig): string {
  let standardized = locale;
  try {
    standardized = standardizeLocale(locale);
  } catch {
    // keep as given
  }
  if (config.locales.includes(standardized)) return standardized;
  try {
    return determineLocale(standardized, config.locales) ?? standardized;
  } catch {
    return standardized;
  }
}

/** Pin the locale for the current request (call it at the top of a layout/page, before rendering `<T>`). */
export function setRequestLocale(locale: string): void {
  store().locale = normalize(locale, getGenericTranslationConfig());
}

/** Synchronous view of the request locale: whatever `setRequestLocale` stored, else the default locale. */
export function getRequestLocale(): string {
  return store().locale ?? getGenericTranslationConfig().defaultLocale;
}

/** The locale of the current request: `setRequestLocale()` value, then the registered resolver, then the default. */
export async function getLocale(): Promise<string> {
  const scoped = store();
  if (scoped.locale) return scoped.locale;
  const config = getGenericTranslationConfig();
  if (localeResolver) {
    try {
      const resolved = await localeResolver();
      if (resolved) {
        const locale = normalize(resolved, config);
        scoped.locale = locale;
        return locale;
      }
    } catch {
      // resolver unavailable in this context
    }
  }
  return config.defaultLocale;
}

// ---------------------------------------------------------------------------
// translations + dictionary loading
// ---------------------------------------------------------------------------

const translationCache = new Map<string, { at: number; promise: Promise<TranslationMap> }>();

function needsTranslation(defaultLocale: string, locale: string): boolean {
  try {
    return requiresTranslation(defaultLocale, locale);
  } catch {
    return defaultLocale !== locale;
  }
}

async function readJsonFile(path: string): Promise<unknown | undefined> {
  try {
    const fs = await import(/* webpackIgnore: true */ /* @vite-ignore */ "node:fs/promises");
    return JSON.parse(await fs.readFile(path, "utf8"));
  } catch {
    return undefined;
  }
}

function cwd(): string {
  try {
    return process.cwd();
  } catch {
    return ".";
  }
}

async function loadTranslationMap(locale: string, config: ResolvedServerConfig): Promise<TranslationMap> {
  if (config.loadTranslations) return (await config.loadTranslations(locale)) ?? {};
  if (/^[A-Za-z0-9-]+$/.test(locale)) {
    const dir = config.translationsDir ?? "public/_generic-translation";
    const base = /^(\/|[A-Za-z]:[\\/])/.test(dir) ? dir : `${cwd()}/${dir}`;
    const local = await readJsonFile(`${base}/${locale}.json`);
    if (local && typeof local === "object") return local as TranslationMap;
  }
  if (config.projectId) {
    return new GenericTranslation({ projectId: config.projectId, baseUrl: config.baseUrl }).fetchCdn(locale);
  }
  return {};
}

/**
 * The translation map for `locale` (default: the request locale). Sources, in order:
 * `configureGenericTranslation({ loadTranslations })`, `public/_generic-translation/{locale}.json`, the Generic Translation CDN.
 * Never rejects — a failed load yields `{}` so pages render their source content.
 */
export async function getTranslations(locale?: string): Promise<TranslationMap> {
  const config = getGenericTranslationConfig();
  const target = locale ?? (await getLocale());
  if (!needsTranslation(config.defaultLocale, target)) return {};
  const ttl = config.cacheTtlMs ?? (isDev() ? 0 : 60_000);
  const cached = translationCache.get(target);
  if (cached && Date.now() - cached.at <= ttl) return cached.promise;
  const promise = loadTranslationMap(target, config).catch((error: unknown) => {
    logOnce("warn", `[generic-translation] could not load translations for "${target}": ${(error as Error)?.message ?? error}`);
    translationCache.delete(target);
    return {} as TranslationMap;
  });
  translationCache.set(target, { at: Date.now(), promise });
  return promise;
}

let dictionaryCache: Promise<Dictionary> | undefined;

/** The source dictionary: `configureGenericTranslation({ dictionary })`, else the JSON file at `GENERIC_TRANSLATION_DICTIONARY_PATH`. */
export async function loadDictionary(): Promise<Dictionary> {
  const config = getGenericTranslationConfig();
  if (config.dictionary) return config.dictionary;
  const path = read(() => process.env.GENERIC_TRANSLATION_DICTIONARY_PATH);
  if (!path) return {};
  if (dictionaryCache && !isDev()) return dictionaryCache;
  dictionaryCache = readJsonFile(/^(\/|[A-Za-z]:)/.test(path) ? path : `${cwd()}/${path}`).then((json) =>
    json && typeof json === "object" ? (json as Dictionary) : {},
  );
  return dictionaryCache;
}

async function getEnv(locale?: string): Promise<TranslateEnv> {
  const config = getGenericTranslationConfig();
  const target = locale ? normalize(locale, config) : await getLocale();
  return { locale: target, defaultLocale: config.defaultLocale, translations: await getTranslations(target) };
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

/** `const t = await getGenericTranslation(); t("Hello {name}", { name })` */
export async function getGenericTranslation(locale?: string): Promise<TranslateFunction> {
  return createT(await getEnv(locale));
}

/** `const d = await getDictionary(); d("nav.home")` */
export async function getDictionary(locale?: string): Promise<DictionaryFunction> {
  const [env, dictionary] = await Promise.all([getEnv(locale), loadDictionary()]);
  return createD(flattenDictionary(dictionary), env);
}

export interface ServerTProps {
  children?: ReactNode;
  context?: string;
  id?: string;
  /** Override the request locale for this element. */
  locale?: string;
}

/**
 * Server Component flavour of `<T>`. Inside it use `Var`, `Num`, `Plural`… imported from
 * `@generic-translation/react/server` (or `/next`), not from the client entry point.
 */
export async function T({ children, context, locale }: ServerTProps): Promise<ReactNode> {
  return translateJsx(children, context, await getEnv(locale));
}

// --- runtime (on-demand) translation ---------------------------------------------------------------

const runtimeCache = new Map<string, Promise<string | undefined>>();
const RUNTIME_CACHE_LIMIT = 5000;

async function translateAtRuntime(
  source: string,
  locale: string,
  meta: { context?: string; dataFormat?: DataFormat },
): Promise<string | undefined> {
  const config = getGenericTranslationConfig();
  if (!config.apiKey) {
    devWarn("tx()/<Tx> need GENERIC_TRANSLATION_API_KEY on the server; showing source content instead");
    return undefined;
  }
  const key = `${locale}\u0000${meta.dataFormat ?? "ICU"}\u0000${meta.context ?? ""}\u0000${source}`;
  const cached = runtimeCache.get(key);
  if (cached) return cached;
  const client = new GenericTranslation({
    projectId: config.projectId,
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
    sourceLocale: config.defaultLocale,
  });
  const promise = client
    .translate(source, locale, {
      ...(meta.context ? { context: meta.context } : {}),
      ...(meta.dataFormat ? { dataFormat: meta.dataFormat } : {}),
    })
    .then((result) => (result.success && typeof result.translation === "string" ? result.translation : undefined))
    .catch((error: unknown) => {
      logOnce("warn", `[generic-translation] runtime translation failed: ${(error as Error)?.message ?? error}`);
      return undefined;
    })
    .then((translation) => {
      if (translation === undefined) runtimeCache.delete(key); // retry next time
      return translation;
    });
  if (runtimeCache.size >= RUNTIME_CACHE_LIMIT) runtimeCache.clear();
  runtimeCache.set(key, promise);
  return promise;
}

export interface TxOptions {
  /** Target locale. Defaults to the request locale. */
  locale?: string;
  context?: string;
  /** `"ICU"` (default) or `"STRING"` for opaque text that must not be parsed (user content, etc.). */
  dataFormat?: DataFormat;
  /** Values for the ICU placeholders in `content`. */
  values?: Record<string, unknown>;
}

function formatSafe(message: string, options: TxOptions, locales: string[]): string | undefined {
  try {
    return formatMessage(message, options.values, { locales, dataFormat: options.dataFormat });
  } catch {
    return undefined;
  }
}

/**
 * Translate a string at request time through the Generic Translation API (server only, uses `GENERIC_TRANSLATION_API_KEY`).
 * For content that is not known at build time. Resolves to the source text if anything fails.
 */
export async function tx(content: string, options: TxOptions = {}): Promise<string> {
  const config = getGenericTranslationConfig();
  const locale = options.locale ? normalize(options.locale, config) : await getLocale();
  const source = () => formatSafe(content, options, [config.defaultLocale]) ?? content;
  if (!needsTranslation(config.defaultLocale, locale)) return source();
  const format = options.dataFormat ?? "ICU";
  let translation: string | undefined;
  if (format === "ICU") {
    translation = (await getTranslations(locale))[hashMessage(content, options.context)];
  }
  translation ??= await translateAtRuntime(content, locale, { context: options.context, dataFormat: options.dataFormat });
  if (translation === undefined) return source();
  return formatSafe(translation, options, [locale, config.defaultLocale]) ?? source();
}

export interface TxProps {
  children?: ReactNode;
  context?: string;
  locale?: string;
}

/**
 * Like `<T>`, but strings missing from the published translations are translated on demand
 * through the Generic Translation API while the server renders.
 */
export async function Tx({ children, context, locale }: TxProps): Promise<ReactNode> {
  const env = await getEnv(locale);
  const serialized = serializeChildren(children, context);
  if (!serialized) return children;
  let translation = env.translations?.[serialized.hash];
  if (translation === undefined && needsTranslation(env.defaultLocale, env.locale)) {
    translation = await translateAtRuntime(serialized.message, env.locale, { context });
  }
  return renderSerialized(serialized, translation, env, children);
}

// --- variable + formatting components (server implementations) ---------------------------------------

const components = createComponents(() => ({
  locale: getRequestLocale(),
  defaultLocale: getGenericTranslationConfig().defaultLocale,
}));

export const Var = components.Var;
export const Num = components.Num;
export const Currency = components.Currency;
export const DateTime = components.DateTime;
export const RelativeTime = components.RelativeTime;
export const Plural = components.Plural;
export const Branch = components.Branch;

export type { Dictionary, DictionaryFunction, TranslateFunction, TranslateEnv };
export type { MessageValues, DictionaryLeaf } from "./internal/translate";
export type {
  VarProps,
  NumProps,
  CurrencyProps,
  DateTimeProps,
  RelativeTimeProps,
  PluralProps,
  BranchProps,
} from "./internal/components";
