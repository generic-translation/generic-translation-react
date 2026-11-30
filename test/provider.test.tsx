import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LocaleSelector,
  GenericTranslationProvider,
  T,
  Var,
  useDictionary,
  useLocale,
  useLocaleDirection,
  useLocaleProperties,
  useLocales,
  useGenericTranslation,
  useSetLocale,
} from "@generic-translation/react";
import { h, translations } from "./helpers";

const greeting = (name: string) => (
  <>
    Hello <b><Var>{name}</Var></b>
  </>
);
const maps: Record<string, Record<string, string>> = {
  fr: { ...translations([greeting("x"), "Bonjour <0>{v0}</0>"]), [h("Cart ({count, number})")]: "Panier ({count, number})" },
  es: { ...translations([greeting("x"), "Hola <0>{v0}</0>"]) },
  ar: { ...translations([greeting("x"), "مرحبا <0>{v0}</0>"]) },
};

function App() {
  const t = useGenericTranslation();
  const locale = useLocale();
  const setLocale = useSetLocale();
  return (
    <div>
      <p data-testid="t"><T>{greeting("Ada")}</T></p>
      <p data-testid="s">{t("Cart ({count, number})", { count: 1234 })}</p>
      <p data-testid="locale">{locale}</p>
      <button onClick={() => void setLocale("es")}>es</button>
      <LocaleSelector data-testid="select" />
    </div>
  );
}

function clearPersistence() {
  document.cookie = "generic-translation-locale=; path=/; max-age=0";
  window.localStorage.clear();
  document.documentElement.removeAttribute("lang");
  document.documentElement.removeAttribute("dir");
}

beforeEach(clearPersistence);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("GenericTranslationProvider", () => {
  it("renders the initial locale with the supplied translations", () => {
    render(
      <GenericTranslationProvider locale="fr" defaultLocale="en" locales={["fr", "es"]} translations={maps.fr}>
        <App />
      </GenericTranslationProvider>,
    );
    expect(screen.getByTestId("t").innerHTML).toBe("Bonjour <b>Ada</b>");
    expect(screen.getByTestId("s").textContent).toBe(`Panier (${new Intl.NumberFormat("fr").format(1234)})`);
    expect(document.documentElement.lang).toBe("fr");
    expect(document.documentElement.dir).toBe("ltr");
  });

  it("switches locale through loadTranslations, keeping the old content until the new map arrives", async () => {
    let release!: (map: Record<string, string>) => void;
    const loadTranslations = vi.fn(
      (locale: string) =>
        new Promise<Record<string, string>>((resolve) => {
          release = () => resolve(maps[locale] ?? {});
        }),
    );
    const onLocaleChange = vi.fn();
    render(
      <GenericTranslationProvider
        locale="fr"
        defaultLocale="en"
        locales={["fr", "es"]}
        translations={maps.fr}
        loadTranslations={loadTranslations}
        onLocaleChange={onLocaleChange}
      >
        <App />
      </GenericTranslationProvider>,
    );
    fireEvent.click(screen.getByText("es"));
    await waitFor(() => expect(loadTranslations).toHaveBeenCalledWith("es"));
    expect(screen.getByTestId("t").innerHTML).toBe("Bonjour <b>Ada</b>");
    expect(screen.getByTestId("select").getAttribute("aria-busy")).toBe("true");

    await act(async () => release({}));
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Hola <b>Ada</b>"));
    expect(screen.getByTestId("locale").textContent).toBe("es");
    // untranslated string falls back to the source, formatted for the source language
    expect(screen.getByTestId("s").textContent).toBe("Cart (1,234)");
    expect(onLocaleChange).toHaveBeenCalledWith("es");
    expect(document.documentElement.lang).toBe("es");
    expect(document.cookie).toContain("generic-translation-locale=es");
    expect(window.localStorage.getItem("generic-translation-locale")).toBe("es");
    expect(screen.getByTestId("select").getAttribute("aria-busy")).toBeNull();
  });

  it("switching back to the default locale needs no load; maps are cached", async () => {
    const loadTranslations = vi.fn(async (locale: string) => maps[locale] ?? {});
    render(
      <GenericTranslationProvider defaultLocale="en" locales={["fr", "es"]} loadTranslations={loadTranslations} detectLocale={false}>
        <App />
      </GenericTranslationProvider>,
    );
    expect(screen.getByTestId("t").innerHTML).toBe("Hello <b>Ada</b>");
    const select = screen.getByTestId("select") as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual(["en", "fr", "es"]);
    expect([...select.options].map((option) => option.textContent)).toEqual(["English", "Français", "Español"]);

    fireEvent.change(select, { target: { value: "fr" } });
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Bonjour <b>Ada</b>"));
    fireEvent.change(select, { target: { value: "en" } });
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Hello <b>Ada</b>"));
    fireEvent.change(select, { target: { value: "fr" } });
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Bonjour <b>Ada</b>"));
    expect(loadTranslations).toHaveBeenCalledTimes(1);
  });

  it("sets dir=rtl for right-to-left locales", async () => {
    render(
      <GenericTranslationProvider defaultLocale="en" locales={["ar"]} loadTranslations={async (l) => maps[l] ?? {}} detectLocale={false}>
        <App />
        <Direction />
      </GenericTranslationProvider>,
    );
    function Direction() {
      const direction = useLocaleDirection();
      const properties = useLocaleProperties();
      const all = useLocales();
      const setLocale = useSetLocale();
      return (
        <button data-testid="dir" onClick={() => void setLocale("ar")}>
          {direction}:{properties.code}:{all.join(",")}
        </button>
      );
    }
    expect(screen.getByTestId("dir").textContent).toBe("ltr:en:en,ar");
    fireEvent.click(screen.getByTestId("dir"));
    await waitFor(() => expect(document.documentElement.dir).toBe("rtl"));
    expect(screen.getByTestId("dir").textContent).toBe("rtl:ar:en,ar");
    expect(screen.getByTestId("t").innerHTML).toBe("مرحبا <b>Ada</b>");
  });

  it("adopts the saved locale after mount when no locale prop is given", async () => {
    document.cookie = "generic-translation-locale=fr; path=/";
    const loadTranslations = vi.fn(async (locale: string) => maps[locale] ?? {});
    render(
      <GenericTranslationProvider defaultLocale="en" locales={["fr", "es"]} loadTranslations={loadTranslations}>
        <App />
      </GenericTranslationProvider>,
    );
    // first render is always the default locale (matches what a server would have sent)
    expect(screen.getByTestId("t").innerHTML).toBe("Hello <b>Ada</b>");
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Bonjour <b>Ada</b>"));
  });

  it("an explicit locale prop wins over saved preferences and follows prop changes", async () => {
    document.cookie = "generic-translation-locale=es; path=/";
    const view = (locale: string) => (
      <GenericTranslationProvider locale={locale} defaultLocale="en" locales={["fr", "es"]} translations={maps[locale]}>
        <App />
      </GenericTranslationProvider>
    );
    const { rerender } = render(view("fr"));
    await act(async () => {});
    expect(screen.getByTestId("t").innerHTML).toBe("Bonjour <b>Ada</b>");
    rerender(view("es"));
    expect(screen.getByTestId("t").innerHTML).toBe("Hola <b>Ada</b>");
    expect(screen.getByTestId("locale").textContent).toBe("es");
  });

  it("loads translations for a locale given without a map", async () => {
    render(
      <GenericTranslationProvider locale="fr" defaultLocale="en" locales={["fr"]} loadTranslations={async (l) => maps[l] ?? {}}>
        <App />
      </GenericTranslationProvider>,
    );
    expect(screen.getByTestId("t").innerHTML).toBe("Hello <b>Ada</b>");
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Bonjour <b>Ada</b>"));
  });

  it("a failing loader degrades to source content", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(
      <GenericTranslationProvider
        defaultLocale="en"
        locales={["es"]}
        detectLocale={false}
        loadTranslations={async () => {
          throw new Error("offline");
        }}
      >
        <App />
      </GenericTranslationProvider>,
    );
    fireEvent.click(screen.getByText("es"));
    await waitFor(() => expect(screen.getByTestId("locale").textContent).toBe("es"));
    expect(screen.getByTestId("t").innerHTML).toBe("Hello <b>Ada</b>");
  });

  it("fetches from the CDN when only projectId is given", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe("https://cdn.test/cdn/prj_demo/es.json");
      return new Response(JSON.stringify(maps.es), { headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <GenericTranslationProvider defaultLocale="en" locales={["es"]} projectId="prj_demo" baseUrl="https://cdn.test" detectLocale={false}>
        <App />
      </GenericTranslationProvider>,
    );
    fireEvent.click(screen.getByText("es"));
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Hola <b>Ada</b>"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1 as never] as RequestInit | undefined;
    expect(JSON.stringify(init?.headers ?? {})).not.toMatch(/authorization/i);
  });

  it("ignores unsupported locales", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    function Bad() {
      const setLocale = useSetLocale();
      return <button onClick={() => void setLocale("zz")}>bad</button>;
    }
    render(
      <GenericTranslationProvider defaultLocale="en" locales={["fr"]} detectLocale={false}>
        <App />
        <Bad />
      </GenericTranslationProvider>,
    );
    fireEvent.click(screen.getByText("bad"));
    await act(async () => {});
    expect(screen.getByTestId("locale").textContent).toBe("en");
  });
});

describe("useGenericTranslation / useDictionary", () => {
  function Strings() {
    const t = useGenericTranslation();
    const d = useDictionary();
    return (
      <ul>
        <li data-testid="plural">{t("{n, plural, one {# file} other {# files}}", { n: 3 })}</li>
        <li data-testid="context">{t("Open", { $context: "verb" })}|{t("Open", { $context: "adjective" })}</li>
        <li data-testid="broken">{t("Broken {name}", { name: "x" })}</li>
        <li data-testid="tags">{t("Read <b>this</b>", { b: (chunks: string) => `*${chunks}*` })}</li>
        <li data-testid="dict">{d("nav.home")}|{d("nav.greeting", { name: "Ada" })}|{d("nav.missing")}</li>
      </ul>
    );
  }
  const dictionary = { nav: { home: "Home", greeting: ["Welcome back, {name}", { context: "header" }] as [string, { context: string }] } };
  const fr = {
    [h("{n, plural, one {# file} other {# files}}")]: "{n, plural, one {# fichier} other {# fichiers}}",
    [h("Open", "verb")]: "Ouvrir",
    [h("Open", "adjective")]: "Ouvert",
    [h("Broken {name}")]: "Cassé {name",
    [h("Read <b>this</b>")]: "Lisez <b>ceci</b>",
    [h("Home")]: "Accueil",
    [h("Welcome back, {name}", "header")]: "Bon retour, {name}",
  };

  it("formats source messages in the default locale", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(
      <GenericTranslationProvider defaultLocale="en" locales={["fr"]} dictionary={dictionary} detectLocale={false}>
        <Strings />
      </GenericTranslationProvider>,
    );
    expect(screen.getByTestId("plural").textContent).toBe("3 files");
    expect(screen.getByTestId("context").textContent).toBe("Open|Open");
    expect(screen.getByTestId("tags").textContent).toBe("Read *this*");
    expect(screen.getByTestId("dict").textContent).toBe("Home|Welcome back, Ada|nav.missing");
  });

  it("translates by hash (+context) and falls back on invalid translations", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    render(
      <GenericTranslationProvider locale="fr" defaultLocale="en" locales={["fr"]} translations={fr} dictionary={dictionary}>
        <Strings />
      </GenericTranslationProvider>,
    );
    expect(screen.getByTestId("plural").textContent).toBe("3 fichiers");
    expect(screen.getByTestId("context").textContent).toBe("Ouvrir|Ouvert");
    expect(screen.getByTestId("broken").textContent).toBe("Broken x");
    expect(screen.getByTestId("tags").textContent).toBe("Lisez *ceci*");
    expect(screen.getByTestId("dict").textContent).toBe("Accueil|Bon retour, Ada|nav.missing");
  });

  it("returns the raw source when the source itself is not valid ICU", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function Bad() {
      const t = useGenericTranslation();
      return <p data-testid="bad">{t("Oops {")}</p>;
    }
    render(<Bad />);
    expect(screen.getByTestId("bad").textContent).toBe("Oops {");
  });
});

describe("devApiKey", () => {
  it("translates missing strings on demand in one debounced batch", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { targetLocale: string; requests: { source: string; context?: string }[] };
      return new Response(
        JSON.stringify({
          results: body.requests.map((request) => ({
            hash: h(request.source, request.context),
            success: true,
            cached: false,
            translation: request.source.replace("Hello", "Hallo").replace("Cart", "Warenkorb"),
          })),
        }),
        { headers: { "content-type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <GenericTranslationProvider locale="de" defaultLocale="en" locales={["de"]} translations={{}} projectId="prj_demo" baseUrl="https://api.test" devApiKey="gt-api-dev">
        <App />
      </GenericTranslationProvider>,
    );
    expect(screen.getByTestId("t").innerHTML).toBe("Hello <b>Ada</b>");
    await waitFor(() => expect(screen.getByTestId("t").innerHTML).toBe("Hallo <b>Ada</b>"));
    expect(screen.getByTestId("s").textContent).toBe(`Warenkorb (${new Intl.NumberFormat("de").format(1234)})`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.test/v1/projects/prj_demo/translate");
    const body = JSON.parse(String(init?.body));
    expect(body.targetLocale).toBe("de");
    expect(body.requests.map((request: { source: string }) => request.source).sort()).toEqual([
      "Cart ({count, number})",
      "Hello <0>{v0}</0>",
    ]);
    expect(JSON.stringify(init?.headers)).toContain("gt-api-dev");
  });

  it("is ignored with a loud error in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(
      <GenericTranslationProvider locale="de" defaultLocale="en" locales={["de"]} translations={{}} projectId="prj_demo" devApiKey="gt-api-dev">
        <T>Hello</T>
      </GenericTranslationProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(error.mock.calls.some((call) => /SECURITY WARNING/.test(String(call[0])))).toBe(true);
  });
});
