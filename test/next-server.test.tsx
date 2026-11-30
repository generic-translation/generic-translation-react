import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashSourceSync } from "@generic-translation/core";
import { T, useLocale } from "@generic-translation/react";

const request = vi.hoisted(() => ({ header: undefined as string | undefined, cookie: undefined as string | undefined }));

vi.mock("next/headers.js", () => ({
  headers: async () => new Headers(request.header ? { "x-generic-translation-locale": request.header } : {}),
  cookies: async () => ({
    get: (name: string) => (name === "generic-translation-locale" && request.cookie ? { name, value: request.cookie } : undefined),
  }),
}));

const next = await import("@generic-translation/react/next");

const dir = mkdtempSync(join(tmpdir(), "generic-translation-next-"));
writeFileSync(join(dir, "fr.json"), JSON.stringify({ [hashSourceSync({ source: "Hello <0>world</0>" })]: "Bonjour <0>le monde</0>" }));
writeFileSync(join(dir, "es.json"), JSON.stringify({ [hashSourceSync({ source: "Hello <0>world</0>" })]: "Hola <0>mundo</0>" }));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function Page() {
  return (
    <p data-locale={useLocale()}>
      <T>
        Hello <b>world</b>
      </T>
    </p>
  );
}

describe("@generic-translation/react/next server integration", () => {
  beforeEach(() => {
    request.header = undefined;
    request.cookie = undefined;
    next.configureGenericTranslation({ defaultLocale: "en", locales: ["fr", "es"], translationsDir: dir, cacheTtlMs: 0 });
  });

  it("getLocale reads the middleware header first, then the cookie, then the default", async () => {
    next.registerLocaleResolver(undefined);
    // re-import registers the Next resolver again; emulate a fresh request each time
    const resolveFresh = async () => {
      vi.resetModules();
      const fresh = await import("@generic-translation/react/next");
      fresh.configureGenericTranslation({ defaultLocale: "en", locales: ["fr", "es"], translationsDir: dir });
      return fresh.getLocale();
    };
    request.header = "fr";
    request.cookie = "es";
    expect(await resolveFresh()).toBe("fr");
    request.header = undefined;
    expect(await resolveFresh()).toBe("es");
    request.cookie = undefined;
    expect(await resolveFresh()).toBe("en");
  });

  it("the server GenericTranslationProvider loads public/_generic-translation/{locale}.json and hydrates the client provider", async () => {
    const element = await next.GenericTranslationProvider({ locale: "fr", children: <Page /> });
    const html = renderToString(element as React.ReactElement);
    expect(html).toContain('data-locale="fr"');
    expect(html).toContain("Bonjour <b>le monde</b>");
  });

  it("the server GenericTranslationProvider follows the request locale and renders source in the default locale", async () => {
    next.setRequestLocale("es");
    expect(renderToString((await next.GenericTranslationProvider({ children: <Page /> })) as React.ReactElement)).toContain(
      "Hola <b>mundo</b>",
    );
    next.setRequestLocale("en");
    expect(renderToString((await next.GenericTranslationProvider({ children: <Page /> })) as React.ReactElement)).toContain(
      "Hello <b>world</b>",
    );
  });

  it("server T and getGenericTranslation use the same files", async () => {
    next.setRequestLocale("fr");
    const out = await next.T({ children: <>Hello <b>world</b></> });
    expect(renderToString(<p>{out}</p>)).toBe("<p>Bonjour <b>le monde</b></p>");
    const t = await next.getGenericTranslation();
    expect(t("Hello <0>world</0>")).toBe("Bonjour le monde");
  });
});
