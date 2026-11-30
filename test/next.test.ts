// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withGenericTranslation } from "@generic-translation/react/next/config";
import { createGenericTranslationMiddleware } from "@generic-translation/react/next/middleware";
import { localizePath } from "../src/internal/routing";

function request(path: string, init: { cookie?: string; acceptLanguage?: string } = {}) {
  const headers = new Headers();
  if (init.cookie) headers.set("cookie", `generic-translation-locale=${init.cookie}`);
  if (init.acceptLanguage) headers.set("accept-language", init.acceptLanguage);
  return new NextRequest(new URL(path, "https://example.com"), { headers });
}
const locationOf = (response: Response) => new URL(response.headers.get("location")!).pathname;
const rewriteOf = (response: Response) => {
  const target = response.headers.get("x-middleware-rewrite");
  return target ? new URL(target).pathname : null;
};
const forwardedLocale = (response: Response) => response.headers.get("x-middleware-request-x-generic-translation-locale");

describe("createGenericTranslationMiddleware", () => {
  const base = { locales: ["es", "fr", "ja"], defaultLocale: "en" };

  describe('localePrefix "as-needed" (default)', () => {
    const middleware = createGenericTranslationMiddleware(base);

    it("serves the default locale without a prefix via an internal rewrite", () => {
      const response = middleware(request("/about"));
      expect(response.status).toBe(200);
      expect(rewriteOf(response)).toBe("/en/about");
      expect(forwardedLocale(response)).toBe("en");
    });

    it("redirects to the visitor's language from Accept-Language", () => {
      const response = middleware(request("/about?x=1", { acceptLanguage: "fr-CA,fr;q=0.9,en;q=0.5" }));
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("https://example.com/fr/about?x=1");
      expect(response.cookies.get("generic-translation-locale")?.value).toBe("fr");
    });

    it("prefers the cookie over Accept-Language", () => {
      expect(locationOf(middleware(request("/", { cookie: "ja", acceptLanguage: "fr" })))).toBe("/ja");
      const stay = middleware(request("/", { cookie: "en", acceptLanguage: "fr" }));
      expect(rewriteOf(stay)).toBe("/en");
    });

    it("passes prefixed URLs through and forwards the locale header", () => {
      const response = middleware(request("/es/pricing", { cookie: "fr" }));
      expect(response.status).toBe(200);
      expect(rewriteOf(response)).toBeNull();
      expect(forwardedLocale(response)).toBe("es");
      expect(response.cookies.get("generic-translation-locale")?.value).toBe("es");
    });

    it("strips a redundant default-locale prefix", () => {
      expect(locationOf(middleware(request("/en/about")))).toBe("/about");
      expect(locationOf(middleware(request("/en")))).toBe("/");
    });

    it("leaves assets, API routes and Next internals alone", () => {
      for (const path of ["/_next/static/x.js", "/api/users", "/favicon.ico", "/_generic-translation/fr.json"]) {
        const response = middleware(request(path, { acceptLanguage: "fr" }));
        expect(response.headers.get("location")).toBeNull();
        expect(rewriteOf(response)).toBeNull();
      }
    });
  });

  describe('localePrefix "always"', () => {
    const middleware = createGenericTranslationMiddleware({ ...base, localePrefix: "always" });

    it("redirects un-prefixed URLs, including for the default locale", () => {
      expect(locationOf(middleware(request("/about")))).toBe("/en/about");
      expect(locationOf(middleware(request("/", { acceptLanguage: "es" })))).toBe("/es");
    });

    it("keeps /en/... as is", () => {
      const response = middleware(request("/en/about"));
      expect(response.status).toBe(200);
      expect(forwardedLocale(response)).toBe("en");
    });

    it("normalizes locale casing", () => {
      expect(locationOf(middleware(request("/FR/about")))).toBe("/fr/about");
    });
  });

  describe('localePrefix "never"', () => {
    const middleware = createGenericTranslationMiddleware({ ...base, localePrefix: "never" });

    it("rewrites internally and never redirects to a prefix", () => {
      const response = middleware(request("/about", { acceptLanguage: "ja" }));
      expect(response.status).toBe(200);
      expect(rewriteOf(response)).toBe("/ja/about");
      expect(forwardedLocale(response)).toBe("ja");
    });

    it("turns a prefixed URL into a saved preference", () => {
      const response = middleware(request("/fr/about"));
      expect(locationOf(response)).toBe("/about");
      expect(response.cookies.get("generic-translation-locale")?.value).toBe("fr");
    });

    it("can run without an app/[locale] segment", () => {
      const plain = createGenericTranslationMiddleware({ ...base, localePrefix: "never", localeSegment: false });
      const response = plain(request("/about", { cookie: "es" }));
      expect(rewriteOf(response)).toBeNull();
      expect(forwardedLocale(response)).toBe("es");
    });
  });

  it("localeDetection: false ignores cookie and header", () => {
    const middleware = createGenericTranslationMiddleware({ ...base, localeDetection: false });
    expect(rewriteOf(middleware(request("/about", { cookie: "fr", acceptLanguage: "ja" })))).toBe("/en/about");
  });
});

describe("localizePath", () => {
  const options = { locales: ["es", "fr"], defaultLocale: "en" };
  it("follows the prefix strategy", () => {
    expect(localizePath("/about", "fr", { ...options, localePrefix: "as-needed" })).toBe("/fr/about");
    expect(localizePath("/fr/about", "en", { ...options, localePrefix: "as-needed" })).toBe("/about");
    expect(localizePath("/fr/about", "en", { ...options, localePrefix: "always" })).toBe("/en/about");
    expect(localizePath("/fr", "es", { ...options, localePrefix: "always" })).toBe("/es");
    expect(localizePath("/fr/about", "es", { ...options, localePrefix: "never" })).toBe("/about");
  });
});

describe("withGenericTranslation", () => {
  let dir: string;
  const keys = [
    "NEXT_PUBLIC_GENERIC_TRANSLATION_PROJECT_ID",
    "NEXT_PUBLIC_GENERIC_TRANSLATION_DEFAULT_LOCALE",
    "NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALES",
    "NEXT_PUBLIC_GENERIC_TRANSLATION_BASE_URL",
    "NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALE_PREFIX",
    "GENERIC_TRANSLATION_DICTIONARY_PATH",
    "GENERIC_TRANSLATION_API_KEY",
    "GENERIC_TRANSLATION_PROJECT_ID",
  ];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "generic-translation-next-"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    for (const key of keys) delete process.env[key];
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    for (const key of keys) delete process.env[key];
  });

  it("injects public settings from generic-translation.config.json and never the API key", () => {
    writeFileSync(
      join(dir, "generic-translation.config.json"),
      JSON.stringify({ projectId: "prj_abc", defaultLocale: "en", locales: ["es", "fr", "ja"], dictionary: "dictionary.json" }),
    );
    writeFileSync(join(dir, "dictionary.json"), JSON.stringify({ nav: { home: "Home" } }));
    process.env.GENERIC_TRANSLATION_API_KEY = "gt-api-secret";
    const config = withGenericTranslation({ reactStrictMode: true, env: { CUSTOM: "1" } }, { localePrefix: "always" });
    expect(config).toEqual({
      reactStrictMode: true,
      env: {
        CUSTOM: "1",
        NEXT_PUBLIC_GENERIC_TRANSLATION_PROJECT_ID: "prj_abc",
        NEXT_PUBLIC_GENERIC_TRANSLATION_DEFAULT_LOCALE: "en",
        NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALES: "es,fr,ja",
        NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALE_PREFIX: "always",
      },
    });
    expect(JSON.stringify(config)).not.toContain("gt-api-secret");
    expect(process.env.NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALES).toBe("es,fr,ja");
    expect(process.env.GENERIC_TRANSLATION_DICTIONARY_PATH).toBe(join(dir, "dictionary.json"));
  });

  it("works without a config file and with option overrides", () => {
    const config = withGenericTranslation({}, { projectId: "prj_x", locales: ["de"], defaultLocale: "en-US" }) as { env: Record<string, string> };
    expect(config.env.NEXT_PUBLIC_GENERIC_TRANSLATION_PROJECT_ID).toBe("prj_x");
    expect(config.env.NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALES).toBe("de");
    expect(config.env.NEXT_PUBLIC_GENERIC_TRANSLATION_DEFAULT_LOCALE).toBe("en-US");
    expect(config.env.NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALE_PREFIX).toBe("as-needed");
  });

  it("refuses to inline an API key", () => {
    expect(() => withGenericTranslation({ env: { GENERIC_TRANSLATION_API_KEY: "gt-api-secret" } })).toThrow(/API key/);
    expect(() => withGenericTranslation({ env: { NEXT_PUBLIC_KEY: "gt-api-secret" } })).toThrow(/API key/);
  });

  it("wraps function configs", async () => {
    const config = withGenericTranslation(async () => ({ poweredByHeader: false }), { locales: ["fr"] });
    const resolved = await (config as (phase: string, context: unknown) => Promise<Record<string, unknown>>)("phase", {});
    expect(resolved.poweredByHeader).toBe(false);
    expect((resolved.env as Record<string, string>).NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALES).toBe("fr");
  });
});
