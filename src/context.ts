import { createContext } from "react";
import { DEFAULT_SOURCE_LOCALE } from "@generic-translation/core";
import type { FlatDictionary, MissingEntry } from "./internal/translate";

export interface GenericTranslationContextValue {
  /** The locale currently being rendered. */
  locale: string;
  /** The locale the source content is written in. */
  defaultLocale: string;
  /** Every selectable locale; the default locale comes first. */
  locales: string[];
  /** Translation map (`hash -> ICU message`) for `locale`. */
  translations: Record<string, string>;
  dictionary: FlatDictionary;
  /** Switch locale. Resolves once the new locale's translations are loaded and rendered. */
  setLocale: (locale: string) => Promise<void>;
  /** True while translations for a locale switch are being fetched. */
  isLoading: boolean;
  /** Dev-only hook used to translate missing strings on demand. */
  reportMissing?: (entry: MissingEntry) => void;
}

const EMPTY = Object.freeze({}) as Record<string, string>;

/** Used when a component renders outside any `<GenericTranslationProvider>`: everything shows its source content. */
export const defaultContextValue: GenericTranslationContextValue = {
  locale: DEFAULT_SOURCE_LOCALE,
  defaultLocale: DEFAULT_SOURCE_LOCALE,
  locales: [DEFAULT_SOURCE_LOCALE],
  translations: EMPTY,
  dictionary: {},
  setLocale: async () => {},
  isLoading: false,
};

export const GenericTranslationContext = createContext<GenericTranslationContextValue>(defaultContextValue);
GenericTranslationContext.displayName = "GenericTranslationContext";
