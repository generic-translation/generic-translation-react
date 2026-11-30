import { createElement, type ReactNode } from "react";
import { cookies, headers } from "next/headers.js";
import { GenericTranslationProvider as ClientGenericTranslationProvider, type GenericTranslationProviderProps as ClientProviderProps } from "@generic-translation/react";
import {
  getLocale as getServerLocale,
  getGenericTranslationConfig,
  getTranslations,
  loadDictionary,
  registerLocaleResolver,
  setRequestLocale,
  type Dictionary,
} from "@generic-translation/react/server";
import { LOCALE_COOKIE, LOCALE_HEADER, type LocalePrefix } from "./internal/routing";

export * from "@generic-translation/react/server";
export { LocaleSelector } from "@generic-translation/react";
// Re-exported for convenience. `next.config.*` and `middleware.*` should import from the lean
// `@generic-translation/react/next/config` and `@generic-translation/react/next/middleware` entry points instead.
export { withGenericTranslation, genericTranslationEnv, readGenericTranslationConfig } from "@generic-translation/react/next/config";
export type { WithGenericTranslationOptions } from "@generic-translation/react/next/config";
export { createGenericTranslationMiddleware } from "@generic-translation/react/next/middleware";
export type { GenericTranslationMiddlewareOptions } from "@generic-translation/react/next/middleware";
export { localizePath } from "./internal/routing";
export type { LocalePrefix };

/** Locale chosen by the Generic Translation middleware (request header), else the `generic-translation-locale` cookie. */
async function resolveNextLocale(): Promise<string | undefined> {
  try {
    const fromHeader = (await headers()).get(LOCALE_HEADER);
    if (fromHeader) return fromHeader;
  } catch {
    // not in a request scope (e.g. static generation without dynamic APIs)
  }
  try {
    return (await cookies()).get(LOCALE_COOKIE)?.value;
  } catch {
    return undefined;
  }
}

registerLocaleResolver(resolveNextLocale);

/**
 * The request locale in Server Components, Route Handlers and Server Actions:
 * `setRequestLocale()` value, then the middleware's `x-generic-translation-locale` header, then the
 * `generic-translation-locale` cookie, then the default locale.
 */
export async function getLocale(): Promise<string> {
  return getServerLocale();
}

export interface GenericTranslationProviderProps {
  children?: ReactNode;
  /** Defaults to `getLocale()`. Pass the `[locale]` route param here to keep pages statically renderable. */
  locale?: string;
  /** Defaults to the server-loaded map (`public/_generic-translation/{locale}.json`, then the CDN). */
  translations?: Record<string, string>;
  /** Defaults to the dictionary file from `generic-translation.config.json`. */
  dictionary?: Dictionary;
  /** Defaults to the value given to `withGenericTranslation` (`"as-needed"`). */
  localePrefix?: LocalePrefix;
  /** DEVELOPMENT ONLY: forwarded to the client provider for on-demand translation. */
  devApiKey?: string;
  detectLocale?: boolean;
  updateHtmlAttributes?: boolean;
}

function prefixFromEnv(): LocalePrefix {
  const value = process.env.NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALE_PREFIX;
  return value === "always" || value === "never" ? value : "as-needed";
}

/**
 * Server Component wrapper for the root layout. Resolves the locale, loads its translations
 * on the server and hands both to the client provider, so the page hydrates without a flash.
 */
export async function GenericTranslationProvider(props: GenericTranslationProviderProps): Promise<ReactNode> {
  if (props.locale) setRequestLocale(props.locale);
  const locale = await getServerLocale();
  const config = getGenericTranslationConfig();
  const [translations, dictionary] = await Promise.all([
    props.translations ?? getTranslations(locale),
    props.dictionary ?? loadDictionary(),
  ]);
  const clientProps: ClientProviderProps = {
    locale,
    defaultLocale: config.defaultLocale,
    locales: config.locales,
    translations,
    dictionary,
    projectId: config.projectId,
    baseUrl: config.baseUrl,
    localeNavigation: { localePrefix: props.localePrefix ?? prefixFromEnv() },
    ...(props.devApiKey ? { devApiKey: props.devApiKey } : {}),
    ...(props.detectLocale !== undefined ? { detectLocale: props.detectLocale } : {}),
    ...(props.updateHtmlAttributes !== undefined ? { updateHtmlAttributes: props.updateHtmlAttributes } : {}),
  };
  return createElement(ClientGenericTranslationProvider, clientProps, props.children);
}
