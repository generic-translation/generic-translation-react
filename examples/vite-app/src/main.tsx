import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { GenericTranslationProvider } from "@generic-translation/react";
import dictionary from "../dictionary.json";
import config from "../generic-translation.config.json";
import { App } from "./App";
import "./styles.css";

// Translation maps are static files written by `generic-translation translate` to public/_generic-translation/[locale].json.
// (Drop `loadTranslations` and pass `projectId={config.projectId}` to read from the Generic Translation CDN instead.)
async function loadTranslations(locale: string): Promise<Record<string, string>> {
  const response = await fetch(`${import.meta.env.BASE_URL}_generic-translation/${locale}.json`);
  return response.ok ? response.json() : {};
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <GenericTranslationProvider
      defaultLocale={config.defaultLocale}
      locales={config.locales}
      dictionary={dictionary}
      loadTranslations={loadTranslations}
    >
      <App />
    </GenericTranslationProvider>
  </StrictMode>,
);
