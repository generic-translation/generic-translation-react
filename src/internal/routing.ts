export type LocalePrefix = "always" | "as-needed" | "never";

export const LOCALE_COOKIE = "generic-translation-locale";
export const LOCALE_HEADER = "x-generic-translation-locale";
export const LOCALE_STORAGE_KEY = "generic-translation-locale";

export interface RoutingOptions {
  locales: string[];
  defaultLocale: string;
  localePrefix?: LocalePrefix;
}

/** Default locale first, then the rest, without duplicates. */
export function allLocales(defaultLocale: string, locales: readonly string[] | undefined): string[] {
  const out = [defaultLocale];
  for (const locale of locales ?? []) if (locale && !out.includes(locale)) out.push(locale);
  return out;
}

/** Split `/fr/about` into `{ locale: "fr", rest: "/about" }` when the first segment is a known locale. */
export function splitLocaleFromPath(pathname: string, locales: readonly string[]): { locale?: string; rest: string } {
  const match = /^\/([^/]+)(\/.*)?$/.exec(pathname);
  if (match) {
    const segment = match[1]!.toLowerCase();
    const locale = locales.find((candidate) => candidate.toLowerCase() === segment);
    if (locale) return { locale, rest: match[2] || "/" };
  }
  return { rest: pathname || "/" };
}

/** The public pathname for `pathname` in `locale` under the given prefix strategy. */
export function localizePath(pathname: string, locale: string, options: RoutingOptions): string {
  const locales = allLocales(options.defaultLocale, options.locales);
  const { rest } = splitLocaleFromPath(pathname, locales);
  const mode = options.localePrefix ?? "as-needed";
  if (mode === "never" || (mode === "as-needed" && locale === options.defaultLocale)) return rest;
  return rest === "/" ? `/${locale}` : `/${locale}${rest}`;
}
