import { hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Branch,
  LocaleSelector,
  GenericTranslationProvider,
  Num,
  Plural,
  T,
  Var,
  useDictionary,
  useGenericTranslation,
} from "@generic-translation/react";
import * as server from "@generic-translation/react/server";
import { h, translations } from "./helpers";

const content = (name: string, count: number) => (
  <>
    Hello <b><Var>{name}</Var></b>, you have{" "}
    <Plural n={count} one={<i>one message</i>} other={<><Num>{count}</Num> messages</>} /> as{" "}
    <Branch branch="admin" admin="an admin">a member</Branch>.
  </>
);
const fr = {
  ...translations([
    content("x", 2),
    "Bonjour <0>{v0}</0>, vous avez {n, plural, one {<1>un message</1>} other {{v1, number} messages}} en tant qu''{branch, select, admin {administrateur} other {membre}}.",
  ]),
  [h("Signed in as {name}")]: "Connecté en tant que {name}",
  [h("Home")]: "Accueil",
};
// HTML-escaped, as react-dom/server emits it.
const expectedFr = `Bonjour <b>Ada</b>, vous avez ${new Intl.NumberFormat("fr").format(1234)} messages en tant qu&#x27;administrateur.`;

function Page() {
  const t = useGenericTranslation();
  const d = useDictionary();
  return (
    <main>
      <p><T>{content("Ada", 1234)}</T></p>
      <p>{t("Signed in as {name}", { name: "Ada" })}</p>
      <p>{d("home")}</p>
      <LocaleSelector />
    </main>
  );
}
const app = (locale: string, map?: Record<string, string>) => (
  <GenericTranslationProvider locale={locale} defaultLocale="en" locales={["fr"]} translations={map} dictionary={{ home: "Home" }}>
    <Page />
  </GenericTranslationProvider>
);

describe("client components under react-dom/server", () => {
  it("renders translated markup without touching browser globals", () => {
    const html = renderToStaticMarkup(app("fr", fr));
    expect(html).toContain(`<p>${expectedFr}</p>`);
    expect(html).toContain("<p>Connecté en tant que Ada</p>");
    expect(html).toContain("<p>Accueil</p>");
    expect(html).toContain('<option value="fr" lang="fr" selected="">Français</option>');
  });

  it("renders source markup in the default locale", () => {
    const html = renderToStaticMarkup(app("en"));
    expect(html).toContain("<p>Hello <b>Ada</b>, you have 1,234 messages as an admin.</p>");
    expect(html).toContain("<p>Signed in as Ada</p>");
  });

  it("hydrates without a mismatch when locale + translations are supplied", async () => {
    document.cookie = "generic-translation-locale=en; path=/"; // a conflicting saved preference must not matter
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    container.innerHTML = renderToString(app("fr", fr));
    const before = container.innerHTML;
    const recoverable: unknown[] = [];
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => {
      root = hydrateRoot(container, app("fr", fr), { onRecoverableError: (err) => recoverable.push(err) });
    });
    expect(recoverable).toEqual([]);
    expect(error).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe(before);
    expect(container.textContent).toContain("Bonjour Ada");
    await act(async () => root.unmount());
    container.remove();
    document.cookie = "generic-translation-locale=; path=/; max-age=0";
  });
});

describe("@generic-translation/react/server", () => {
  const S = server;
  const serverContent = (name: string, count: number) => (
    <>
      Hello <b><S.Var>{name}</S.Var></b>, you have{" "}
      <S.Plural n={count} one={<i>one message</i>} other={<><S.Num>{count}</S.Num> messages</>} /> as{" "}
      <S.Branch branch="admin" admin="an admin">a member</S.Branch>.
    </>
  );

  beforeEach(() => {
    server.configureGenericTranslation({
      defaultLocale: "en",
      locales: ["fr", "es"],
      projectId: "prj_demo",
      baseUrl: "https://api.test",
      apiKey: "gt-api-server",
      dictionary: { home: "Home" },
      loadTranslations: async (locale) => (locale === "fr" ? fr : {}),
      cacheTtlMs: 0,
    });
    server.setRequestLocale("en");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("serializes server components to the same message as the client ones", () => {
    expect(Object.keys(translations([serverContent("x", 2), ""]))).toEqual(
      Object.keys(translations([content("x", 2), ""])),
    );
  });

  it("T renders in the request locale", async () => {
    server.setRequestLocale("fr");
    expect(await server.getLocale()).toBe("fr");
    const node = await server.T({ children: serverContent("Ada", 1234) });
    expect(renderToStaticMarkup(<p>{node}</p>)).toBe(`<p>${expectedFr}</p>`);
  });

  it("T falls back to source in the default locale and for missing strings", async () => {
    const english = await server.T({ children: serverContent("Ada", 1) });
    expect(renderToStaticMarkup(<>{english}</>)).toBe("Hello <b>Ada</b>, you have <i>one message</i> as an admin.");
    const spanish = await server.T({ children: serverContent("Ada", 1), locale: "es" });
    expect(renderToStaticMarkup(<>{spanish}</>)).toBe("Hello <b>Ada</b>, you have <i>one message</i> as an admin.");
  });

  it("setRequestLocale maps to a supported locale", async () => {
    server.setRequestLocale("fr-CA");
    expect(await server.getLocale()).toBe("fr");
    expect(server.getRequestLocale()).toBe("fr");
  });

  it("getGenericTranslation / getDictionary", async () => {
    server.setRequestLocale("fr");
    const t = await server.getGenericTranslation();
    const d = await server.getDictionary();
    expect(t("Signed in as {name}", { name: "Ada" })).toBe("Connecté en tant que Ada");
    expect(t("Not translated {n, number}", { n: 1000 })).toBe("Not translated 1,000");
    expect(d("home")).toBe("Accueil");
    expect((await server.getGenericTranslation("en"))("Signed in as {name}", { name: "Ada" })).toBe("Signed in as Ada");
  });

  it("standalone server formatting components use the request locale", () => {
    server.setRequestLocale("fr");
    expect(renderToStaticMarkup(<S.Num>{1234.5}</S.Num>)).toBe(new Intl.NumberFormat("fr").format(1234.5));
  });

  describe("runtime translation", () => {
    function stubApi() {
      const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { targetLocale: string; requests: { source: string; context?: string }[] };
        return new Response(
          JSON.stringify({
            results: body.requests.map((request) => ({
              hash: h(request.source, request.context),
              success: true,
              cached: false,
              translation: `[${body.targetLocale}] ${request.source}`,
            })),
          }),
          { headers: { "content-type": "application/json" } },
        );
      });
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    it("tx translates through the API with the server key, caches, and formats values", async () => {
      const fetchMock = stubApi();
      server.setRequestLocale("es");
      expect(await server.tx("Order {id} shipped", { values: { id: "A1" } })).toBe("[es] Order A1 shipped");
      expect(await server.tx("Order {id} shipped", { values: { id: "B2" } })).toBe("[es] Order B2 shipped");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(String(url)).toBe("https://api.test/v1/projects/prj_demo/translate");
      expect(JSON.stringify(init?.headers)).toContain("gt-api-server");
    });

    it("tx prefers published translations and skips the default locale", async () => {
      const fetchMock = stubApi();
      expect(await server.tx("Signed in as {name}", { locale: "fr", values: { name: "Ada" } })).toBe(
        "Connecté en tant que Ada",
      );
      expect(await server.tx("Plain {name}", { locale: "en", values: { name: "Ada" } })).toBe("Plain Ada");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("tx with dataFormat STRING never parses the text", async () => {
      stubApi();
      expect(await server.tx("Use {curly} freely", { locale: "es", dataFormat: "STRING" })).toBe("[es] Use {curly} freely");
    });

    it("tx resolves to the source when the API fails", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "nope", code: "internal" }), { status: 500 })));
      expect(await server.tx("Unreachable {x}", { locale: "es", values: { x: 1 } })).toBe("Unreachable 1");
    });

    it("Tx renders JSX translated on demand", async () => {
      const fetchMock = stubApi();
      const node = await server.Tx({ children: <>Fresh <b><S.Var>{"news"}</S.Var></b></>, locale: "es" });
      expect(renderToStaticMarkup(<>{node}</>)).toBe("[es] Fresh <b>news</b>");
      expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).requests[0].source).toBe("Fresh <0>{v0}</0>");
    });
  });
});
