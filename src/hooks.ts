import { useContext, useMemo } from "react";
import { getLocaleDirection, getLocaleProperties, type LocaleProperties } from "@generic-translation/core";
import { GenericTranslationContext, type GenericTranslationContextValue } from "./context";
import {
  createD,
  createT,
  type DictionaryFunction,
  type TranslateEnv,
  type TranslateFunction,
} from "./internal/translate";

/** The raw provider value. Prefer the focused hooks below. */
export function useGenericTranslationContext(): GenericTranslationContextValue {
  return useContext(GenericTranslationContext);
}

export function useTranslateEnv(): TranslateEnv {
  const { locale, defaultLocale, translations, reportMissing } = useContext(GenericTranslationContext);
  return useMemo(
    () => ({ locale, defaultLocale, translations, onMissing: reportMissing }),
    [locale, defaultLocale, translations, reportMissing],
  );
}

/**
 * `const t = useGenericTranslation(); t("Hello {name}", { name })`
 *
 * The first argument is an ICU message in the default locale. Reserved keys in the values
 * object: `$context` (disambiguates the translation and is part of the hash) and `$id`.
 */
export function useGenericTranslation(): TranslateFunction {
  const env = useTranslateEnv();
  return useMemo(() => createT(env), [env]);
}

/** `const d = useDictionary(); d("nav.home")` — look up an entry of the provider's `dictionary` by dot path. */
export function useDictionary(): DictionaryFunction {
  const env = useTranslateEnv();
  const { dictionary } = useContext(GenericTranslationContext);
  return useMemo(() => createD(dictionary, env), [dictionary, env]);
}

/** The locale currently being rendered (BCP 47). */
export function useLocale(): string {
  return useContext(GenericTranslationContext).locale;
}

/** Returns `setLocale(locale)`; the promise resolves when the switch has been applied. */
export function useSetLocale(): (locale: string) => Promise<void> {
  return useContext(GenericTranslationContext).setLocale;
}

/** Every locale the app supports, default locale first. */
export function useLocales(): string[] {
  return useContext(GenericTranslationContext).locales;
}

/** Names, emoji, direction… for `locale` (default: the current one), described in the current locale. */
export function useLocaleProperties(locale?: string): LocaleProperties {
  const current = useContext(GenericTranslationContext).locale;
  const target = locale ?? current;
  return useMemo(() => getLocaleProperties(target, current), [target, current]);
}

/** `"ltr"` or `"rtl"` for `locale` (default: the current one). */
export function useLocaleDirection(locale?: string): "ltr" | "rtl" {
  const current = useContext(GenericTranslationContext).locale;
  return getLocaleDirection(locale ?? current);
}
