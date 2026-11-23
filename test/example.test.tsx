import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LoquaContext, LoquaProvider, type LoquaContextValue } from "@loqua/react";
import { flattenDictionary } from "../src/internal/translate";
import { App } from "../examples/vite-app/src/App";

const example = resolve(__dirname, "../examples/vite-app");
const json = (path: string) => JSON.parse(readFileSync(resolve(example, path), "utf8"));
const config = json("loqua.config.json") as { defaultLocale: string; locales: string[] };
const dictionary = json("dictionary.json");

afterEach(cleanup);

describe("examples/vite-app", () => {
  it.each(config.locales)("every string of the demo has a %s translation in public/_loqua", (locale) => {
    const missing: string[] = [];
    const value: LoquaContextValue = {
      locale,
      defaultLocale: config.defaultLocale,
      locales: [config.defaultLocale, ...config.locales],
      translations: json(`public/_loqua/${locale}.json`),
      dictionary: flattenDictionary(dictionary),
      setLocale: async () => {},
      isLoading: false,
      reportMissing: (entry) => missing.push(entry.source),
    };
    const { container } = render(
      <LoquaContext.Provider value={value}>
        <App />
      </LoquaContext.Provider>,
    );
    expect(missing).toEqual([]);
    expect(container.textContent).not.toMatch(/Welcome back|You have|free plan|Last deployed|your cart/);
  });

  it("renders the Spanish demo as expected", () => {
    const { container } = render(
      <LoquaProvider locale="es" defaultLocale="en" locales={config.locales} translations={json("public/_loqua/es.json")} dictionary={dictionary}>
        <App />
      </LoquaProvider>,
    );
    expect(container.querySelector("h1")?.innerHTML).toBe("Lanza tu app en <em>todos</em> los idiomas");
    expect(container.textContent).toContain("¡Hola de nuevo, Ada!");
    expect(container.textContent).toContain("Tienes 2 mensajes nuevos.");
    // CLDR: Spanish does not group four-digit numbers (minimumGroupingDigits = 2).
    expect(container.textContent).toContain("3000 artículos en tu carrito");
    expect(container.querySelector("footer")?.textContent).toBe("Mostrado en Español es");
  });
});
