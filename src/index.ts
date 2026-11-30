export { GenericTranslationProvider } from "./provider";
export type { GenericTranslationProviderProps, TranslationMap } from "./provider";
export { T, Var, Num, Currency, DateTime, RelativeTime, Plural, Branch, LocaleSelector } from "./components";
export type { TProps, LocaleSelectorProps } from "./components";
export {
  useGenericTranslation,
  useDictionary,
  useLocale,
  useSetLocale,
  useLocales,
  useLocaleProperties,
  useLocaleDirection,
  useGenericTranslationContext,
} from "./hooks";
export { GenericTranslationContext } from "./context";
export type { GenericTranslationContextValue } from "./context";
export type {
  VarProps,
  NumProps,
  CurrencyProps,
  DateTimeProps,
  RelativeTimeProps,
  PluralProps,
  BranchProps,
} from "./internal/components";
export type {
  Dictionary,
  DictionaryLeaf,
  DictionaryFunction,
  TranslateFunction,
  MessageValues,
} from "./internal/translate";
export { localizePath } from "./internal/routing";
export type { LocalePrefix } from "./internal/routing";
export type { LocaleProperties } from "@generic-translation/core";

import type { ReactNode } from "react";
import { serializeChildren as serializeInternal } from "./internal/translate";

/**
 * What `<T context={context}>{children}</T>` serializes to: the ICU source message and its hash
 * (the key in translation maps), or `null` when the children cannot be serialized.
 * Handy in tests and for cross-checking the CLI's static extraction.
 */
export function serializeChildren(children: ReactNode, context?: string): { message: string; hash: string } | null {
  const result = serializeInternal(children, context);
  return result ? { message: result.message, hash: result.hash } : null;
}
