import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LoquaProvider } from "@loqua/react";
import dictionary from "../dictionary.json";
import config from "../loqua.config.json";
import { App } from "./App";
import "./styles.css";

// Translation maps are static files written by `loqua translate` to public/_loqua/[locale].json.
// (Drop `loadTranslations` and pass `projectId={config.projectId}` to read from the Loqua CDN instead.)
async function loadTranslations(locale: string): Promise<Record<string, string>> {
  const response = await fetch(`${import.meta.env.BASE_URL}_loqua/${locale}.json`);
  return response.ok ? response.json() : {};
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LoquaProvider
      defaultLocale={config.defaultLocale}
      locales={config.locales}
      dictionary={dictionary}
      loadTranslations={loadTranslations}
    >
      <App />
    </LoquaProvider>
  </StrictMode>,
);
