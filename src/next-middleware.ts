import { NextResponse, type NextRequest } from "next/server.js";
import { determineLocale, parseAcceptLanguage } from "@generic-translation/core";
import {
  allLocales,
  LOCALE_COOKIE,
  LOCALE_HEADER,
  splitLocaleFromPath,
  type LocalePrefix,
} from "./internal/routing";

export interface GenericTranslationMiddlewareOptions {
  /** Locales you translate into (the default locale is added automatically). */
  locales: string[];
  defaultLocale: string;
  /**
   * - `"always"`: every URL carries a locale (`/en/about`, `/fr/about`).
   * - `"as-needed"` (default): the default locale has no prefix (`/about`, `/fr/about`).
   * - `"never"`: URLs never carry a locale; it comes from the cookie / `Accept-Language`.
   */
  localePrefix?: LocalePrefix;
  /** Use the cookie and `Accept-Language` to pick a locale for un-prefixed URLs. Default `true`. */
  localeDetection?: boolean;
  /**
   * Whether your routes live under an `app/[locale]/…` segment. When `true` (default) requests
   * are internally rewritten to `/{locale}/…`; set `false` to only set the header and cookie.
   */
  localeSegment?: boolean;
  /** Path prefixes the middleware leaves alone. Default: `/_next`, `/_generic-translation`, `/api`, and any file with an extension. */
  ignore?: (pathname: string) => boolean;
}

function defaultIgnore(pathname: string): boolean {
  return (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/_generic-translation") ||
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    /\.[^/]+$/.test(pathname)
  );
}

function join(locale: string, rest: string): string {
  return rest === "/" ? `/${locale}` : `/${locale}${rest}`;
}

/**
 * Locale routing for the Next.js middleware:
 *
 *     // middleware.ts
 *     import { createGenericTranslationMiddleware } from "@generic-translation/react/next/middleware";
 *     export default createGenericTranslationMiddleware({ locales: ["es", "fr"], defaultLocale: "en" });
 *     export const config = { matcher: ["/((?!api|_next|_generic-translation|.*\\..*).*)"] };
 *
 * Resolution order: locale in the URL, `generic-translation-locale` cookie, `Accept-Language`, default locale.
 * The result is forwarded to Server Components in the `x-generic-translation-locale` request header.
 */
export function createGenericTranslationMiddleware(options: GenericTranslationMiddlewareOptions) {
  const locales = allLocales(options.defaultLocale, options.locales);
  const defaultLocale = options.defaultLocale;
  const mode: LocalePrefix = options.localePrefix ?? "as-needed";
  const detection = options.localeDetection !== false;
  const segment = options.localeSegment !== false;
  const ignore = options.ignore ?? defaultIgnore;

  const detect = (request: NextRequest): string => {
    if (!detection) return defaultLocale;
    const cookie = request.cookies.get(LOCALE_COOKIE)?.value;
    if (cookie) {
      const fromCookie = determineLocale(cookie, locales);
      if (fromCookie) return fromCookie;
    }
    const header = request.headers.get("accept-language");
    if (header) {
      const fromHeader = determineLocale(parseAcceptLanguage(header), locales);
      if (fromHeader) return fromHeader;
    }
    return defaultLocale;
  };

  const finish = (request: NextRequest, response: NextResponse, locale: string): NextResponse => {
    if (request.cookies.get(LOCALE_COOKIE)?.value !== locale) {
      response.cookies.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
    }
    response.headers.set(LOCALE_HEADER, locale);
    return response;
  };

  const redirect = (request: NextRequest, pathname: string, locale: string): NextResponse => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    return finish(request, NextResponse.redirect(url), locale);
  };

  /** Continue to the app with the locale in a request header, rewriting to `/{locale}/…` when asked. */
  const forward = (request: NextRequest, locale: string, rewriteTo?: string): NextResponse => {
    const headers = new Headers(request.headers);
    headers.set(LOCALE_HEADER, locale);
    if (rewriteTo !== undefined && rewriteTo !== request.nextUrl.pathname) {
      const url = request.nextUrl.clone();
      url.pathname = rewriteTo;
      return finish(request, NextResponse.rewrite(url, { request: { headers } }), locale);
    }
    return finish(request, NextResponse.next({ request: { headers } }), locale);
  };

  return function genericTranslationMiddleware(request: NextRequest): NextResponse {
    const { pathname } = request.nextUrl;
    if (ignore(pathname)) return NextResponse.next();

    const { locale: pathLocale, rest } = splitLocaleFromPath(pathname, locales);

    if (mode === "never") {
      // A locale in the URL is treated as an explicit choice, then removed from the URL.
      if (pathLocale) return redirect(request, rest, pathLocale);
      const locale = detect(request);
      return forward(request, locale, segment ? join(locale, rest) : undefined);
    }

    if (pathLocale) {
      if (mode === "as-needed" && pathLocale === defaultLocale) return redirect(request, rest, pathLocale);
      // Normalize casing (`/FR/x` -> `/fr/x`) so routes and static params match.
      const canonical = join(pathLocale, rest);
      if (canonical !== pathname && pathname.replace(/\/$/, "") !== canonical) {
        return redirect(request, canonical, pathLocale);
      }
      return forward(request, pathLocale);
    }

    const locale = detect(request);
    if (mode === "always" || locale !== defaultLocale) return redirect(request, join(locale, rest), locale);
    return forward(request, defaultLocale, segment ? join(defaultLocale, rest) : undefined);
  };
}

export type { LocalePrefix };
