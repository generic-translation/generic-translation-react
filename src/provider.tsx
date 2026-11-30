import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_SOURCE_LOCALE,
  determineLocale,
  getLocaleDirection,
  GenericTranslation,
  requiresTranslation,
  standardizeLocale,
} from "@generic-translation/core";
import { GenericTranslationContext, type GenericTranslationContextValue } from "./context";
import { devWarn, isProduction, logOnce } from "./internal/env";
import {
  allLocales,
  LOCALE_COOKIE,
  LOCALE_STORAGE_KEY,
  localizePath,
  type LocalePrefix,
} from "./internal/routing";
import { flattenDictionary, type Dictionary, type MissingEntry } from "./internal/translate";

export type TranslationMap = Record<string, string>;

export interface GenericTranslationProviderProps {
  children?: ReactNode;
  /**
   * The locale to render. Supply it (together with `translations`) when rendering on a server
   * so the first client render matches. When omitted the provider starts in `defaultLocale`
   * and, after mount, switches to the visitor's saved or browser language.
   */
  locale?: string;
  /** The locale your source content is written in. Defaults to `"en"`. */
  defaultLocale?: string;
  /** The locales you translate into (the default locale is added automatically). */
  locales?: string[];
  /** Translation map for the initial locale (`{ [hash]: message }`). */
  translations?: TranslationMap;
  /** Load the translation map of a locale, e.g. `(l) => fetch(`/_generic-translation/${l}.json`).then(r => r.json())`. */
  loadTranslations?: (locale: string) => Promise<TranslationMap>;
  /** With no `loadTranslations`, translations are fetched from the Generic Translation CDN for this project. */
  projectId?: string;
  /** Generic Translation API origin. Defaults to the hosted API. */
  baseUrl?: string;
  /**
   * DEVELOPMENT ONLY. A project API key used to translate missing strings on demand while you
   * work. Ignored (with a loud console error) when `NODE_ENV` is `production`.
   */
  devApiKey?: string;
  /** Nested dictionary for `useDictionary()`; leaves are `"message"` or `["message", { context }]`. */
  dictionary?: Dictionary;
  /** Called after the locale changed. */
  onLocaleChange?: (locale: string) => void;
  /** Pick up the saved / browser language after mount when no `locale` prop is given. Default `true`. */
  detectLocale?: boolean;
  /** Keep `<html lang>` and `<html dir>` in sync with the locale. Default `true`. */
  updateHtmlAttributes?: boolean;
  /**
   * For apps whose server decides the locale from the URL/cookie (e.g. Next.js with the Generic Translation
   * middleware): switching locale saves the cookie and navigates to the localized URL instead
   * of swapping translations in place.
   */
  localeNavigation?: { localePrefix: LocalePrefix };
}

const EMPTY: TranslationMap = Object.freeze({}) as TranslationMap;
const DEV_BATCH_SIZE = 50;
const DEV_DEBOUNCE_MS = 50;

function std(locale: string): string {
  try {
    return standardizeLocale(locale);
  } catch {
    return locale;
  }
}

function needsTranslation(defaultLocale: string, locale: string): boolean {
  try {
    return requiresTranslation(defaultLocale, locale);
  } catch {
    return defaultLocale !== locale;
  }
}

function readPersistedLocales(): string[] {
  const found: string[] = [];
  try {
    const match = /(?:^|;\s*)generic-translation-locale=([^;]+)/.exec(document.cookie);
    if (match) found.push(decodeURIComponent(match[1]!));
  } catch {
    // no cookie access
  }
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored) found.push(stored);
  } catch {
    // storage blocked
  }
  return found;
}

function persistLocale(locale: string): void {
  try {
    document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(locale)}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    // no cookie access
  }
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // storage blocked
  }
}

/** Client-side root of Generic Translation: holds the locale, its translations and the dictionary. */
export function GenericTranslationProvider(props: GenericTranslationProviderProps): ReactNode {
  const defaultLocale = std(props.defaultLocale ?? DEFAULT_SOURCE_LOCALE);
  const localesKey = (props.locales ?? []).join(",");
  const locales = useMemo(
    () => allLocales(defaultLocale, (props.locales ?? []).map(std)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [defaultLocale, localesKey],
  );
  const propLocale = props.locale ? std(props.locale) : undefined;

  // --- locale state (follows the `locale` prop when it changes) -------------------------------
  const [current, setCurrent] = useState(() => ({ locale: propLocale ?? defaultLocale, from: propLocale }));
  if (current.from !== propLocale) {
    setCurrent({ locale: propLocale ?? current.locale, from: propLocale });
  }
  const locale = current.from !== propLocale ? (propLocale ?? current.locale) : current.locale;

  // The locale the `translations` prop belongs to.
  const initialLocale = useRef(locale);
  const translationsLocale = propLocale ?? initialLocale.current;

  const [loaded, setLoaded] = useState<Record<string, TranslationMap>>({});
  const [pending, setPending] = useState(0);

  const loader =
    props.loadTranslations ??
    (props.projectId
      ? (target: string) => new GenericTranslation({ projectId: props.projectId, baseUrl: props.baseUrl }).fetchCdn(target)
      : undefined);

  const hasMap = (target: string) =>
    (target === translationsLocale && props.translations !== undefined) || loaded[target] !== undefined;

  const latest = useRef({ locales, defaultLocale, loader, hasMap, props, locale });
  latest.current = { locales, defaultLocale, loader, hasMap, props, locale };

  const inflight = useRef(new Map<string, Promise<TranslationMap>>());
  const fetchLocale = useCallback((target: string): Promise<TranslationMap> => {
    const existing = inflight.current.get(target);
    if (existing) return existing;
    const load = latest.current.loader;
    const promise = Promise.resolve()
      .then(() => (load ? load(target) : EMPTY))
      .then((map) => (map && typeof map === "object" ? map : EMPTY))
      .catch((error: unknown) => {
        logOnce("warn", `[generic-translation] could not load translations for "${target}": ${(error as Error)?.message ?? error}`);
        return EMPTY;
      })
      .then((map) => {
        inflight.current.delete(target);
        setLoaded((previous) => (previous[target] ? previous : { ...previous, [target]: map }));
        return map;
      });
    inflight.current.set(target, promise);
    return promise;
  }, []);

  // --- switching ----------------------------------------------------------------------------
  const requestId = useRef(0);
  const switchTo = useCallback(
    async (requested: string, persist: boolean): Promise<void> => {
      const now = latest.current;
      let target = std(requested);
      if (!now.locales.includes(target)) {
        const matched = determineLocale(target, now.locales);
        if (!matched) {
          devWarn(`setLocale("${requested}") ignored: not one of ${now.locales.join(", ")}`);
          return;
        }
        target = matched;
      }
      if (persist) persistLocale(target);
      if (persist && now.props.localeNavigation && typeof window !== "undefined") {
        const { pathname, search, hash } = window.location;
        const next = localizePath(pathname, target, {
          locales: now.locales,
          defaultLocale: now.defaultLocale,
          localePrefix: now.props.localeNavigation.localePrefix,
        });
        window.location.assign(next + search + hash);
        return;
      }
      const id = ++requestId.current;
      if (!now.hasMap(target) && now.loader && needsTranslation(now.defaultLocale, target)) {
        setPending((count) => count + 1);
        try {
          await fetchLocale(target);
        } finally {
          setPending((count) => count - 1);
        }
        if (id !== requestId.current) return; // a newer switch won
      }
      if (latest.current.locale === target) return;
      setCurrent((state) => ({ ...state, locale: target }));
      latest.current.props.onLocaleChange?.(target);
    },
    [fetchLocale],
  );
  const setLocale = useCallback((next: string) => switchTo(next, true), [switchTo]);

  // After mount: adopt the visitor's saved or browser language (never during render, so SSR
  // output and the first client render always agree).
  useEffect(() => {
    const now = latest.current;
    if (now.props.locale || now.props.detectLocale === false) return;
    const candidates = readPersistedLocales();
    try {
      candidates.push(...(navigator.languages?.length ? navigator.languages : [navigator.language]));
    } catch {
      // no navigator
    }
    const wanted = candidates.filter(Boolean).map(std);
    if (wanted.length === 0) return;
    let match: string | undefined;
    try {
      match = determineLocale(wanted, now.locales);
    } catch {
      match = undefined;
    }
    if (match && match !== now.locale) void switchTo(match, false);
  }, [switchTo]);

  // Translations for a locale we are already showing but have nothing for yet
  // (e.g. `locale` given without `translations`).
  const awaitingLoad = !hasMap(locale) && loader !== undefined && needsTranslation(defaultLocale, locale);
  useEffect(() => {
    if (!awaitingLoad) return;
    setPending((count) => count + 1);
    void fetchLocale(locale).finally(() => setPending((count) => count - 1));
  }, [awaitingLoad, locale, fetchLocale]);

  // <html lang dir>
  const updateHtml = props.updateHtmlAttributes !== false;
  useEffect(() => {
    if (!updateHtml || typeof document === "undefined") return;
    const root = document.documentElement;
    root.lang = locale;
    try {
      root.dir = getLocaleDirection(locale);
    } catch {
      // unknown locale: leave dir alone
    }
  }, [locale, updateHtml]);

  // --- development-only on-demand translation ---------------------------------------------------
  const devKey = props.devApiKey;
  if (devKey && isProduction()) {
    logOnce(
      "error",
      "[generic-translation] SECURITY WARNING: `devApiKey` was passed to <GenericTranslationProvider> in a production build. " +
        "API keys must never ship to browsers. The key is being ignored; remove it and publish " +
        "translations with the CLI or CDN instead.",
    );
  }
  const devEnabled = Boolean(devKey) && !isProduction();
  const queue = useRef(new Map<string, MissingEntry & { locale: string }>());
  const requested = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushMissing = useCallback(async () => {
    timer.current = null;
    const entries = [...queue.current.values()];
    queue.current.clear();
    const { props: p } = latest.current;
    if (!p.devApiKey || entries.length === 0) return;
    const client = new GenericTranslation({ projectId: p.projectId, apiKey: p.devApiKey, baseUrl: p.baseUrl });
    const byLocale = new Map<string, (MissingEntry & { locale: string })[]>();
    for (const entry of entries) {
      const group = byLocale.get(entry.locale) ?? [];
      group.push(entry);
      byLocale.set(entry.locale, group);
    }
    for (const [target, group] of byLocale) {
      for (let start = 0; start < group.length; start += DEV_BATCH_SIZE) {
        const chunk = group.slice(start, start + DEV_BATCH_SIZE);
        try {
          const results = await client.translateMany(
            chunk.map((entry) => (entry.context ? { source: entry.source, context: entry.context } : { source: entry.source })),
            target,
          );
          const additions: TranslationMap = {};
          results.forEach((result, index) => {
            const entry = chunk[index];
            if (entry && result?.success && typeof result.translation === "string") {
              additions[entry.hash] = result.translation;
            }
          });
          if (Object.keys(additions).length > 0) {
            setLoaded((previous) => ({ ...previous, [target]: { ...previous[target], ...additions } }));
          }
        } catch (error) {
          logOnce("warn", `[generic-translation] development translation failed: ${(error as Error)?.message ?? error}`);
        }
      }
    }
  }, []);

  const reportMissing = useCallback(
    (entry: MissingEntry) => {
      if (typeof window === "undefined") return;
      const target = latest.current.locale;
      const key = `${target}:${entry.hash}`;
      if (requested.current.has(key)) return;
      requested.current.add(key);
      queue.current.set(key, { ...entry, locale: target });
      if (timer.current === null) timer.current = setTimeout(() => void flushMissing(), DEV_DEBOUNCE_MS);
    },
    [flushMissing],
  );
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  // --- context value --------------------------------------------------------------------------
  const base = locale === translationsLocale ? props.translations : undefined;
  const extra = loaded[locale];
  const translations = useMemo<TranslationMap>(() => {
    if (base && extra) return { ...base, ...extra };
    return base ?? extra ?? EMPTY;
  }, [base, extra]);

  const dictionary = useMemo(() => flattenDictionary(props.dictionary), [props.dictionary]);
  const canReport = devEnabled && !awaitingLoad;

  const value = useMemo<GenericTranslationContextValue>(
    () => ({
      locale,
      defaultLocale,
      locales,
      translations,
      dictionary,
      setLocale,
      isLoading: pending > 0,
      reportMissing: canReport ? reportMissing : undefined,
    }),
    [locale, defaultLocale, locales, translations, dictionary, setLocale, pending, canReport, reportMissing],
  );

  return <GenericTranslationContext.Provider value={value}>{children(props)}</GenericTranslationContext.Provider>;
}

function children(props: GenericTranslationProviderProps): ReactNode {
  return props.children;
}
